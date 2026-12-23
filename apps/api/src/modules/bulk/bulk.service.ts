import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { once, saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { Category } from '../catalog/category.schema';
import { Product } from '../catalog/product.schema';
import { ProductsService } from '../catalog/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../numbering/numbering.service';
import { AdjustBulkDto, BulkListQueryDto, BulkLotFieldsDto, CloseBulkDto, ConvertBulkDto, CreateBulkDto, UndoConvertDto, VoidBulkDto } from './dto/bulk.dto';
import { BulkMovement, BulkStock } from './bulk.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
const g3 = (mg: number) => `${(mg / 1000).toFixed(3)} g`;
/** Fine weight of a quantity of metal (same rule the supplier purchases use). */
export const fineMgOf = (netMg: number, purityPct: number) => Math.round((netMg * purityPct) / 100);
/** Purity of a lot: given for silver, defaulted from the karat for gold (24K = 100, 22K = 91.6, 18K = 75). */
export function lotPurity(i: { metal: 'GOLD' | 'SILVER'; karat?: number; purityPct?: number }): number {
  if (i.metal === 'GOLD') {
    if (!i.karat) throw new BadRequestException('karat (24, 22 or 18) is required for gold');
    return i.purityPct ?? (i.karat === 22 ? 91.6 : i.karat === 18 ? 75 : 100);
  }
  if (i.purityPct === undefined) throw new BadRequestException('purityPct is required for silver');
  return i.purityPct;
}
export interface LotSource { kind: 'MANUAL' | 'PURCHASE' | 'KARIGAR'; purchaseId?: string; supplierId?: string; karigarId?: string; jobId?: string }

/**
 * Combined (bulk) stock lots.
 *  - A lot is entered once (metal, purity, category, pieces, total weight).
 *  - Individual products are then created/added FROM the lot: one transaction takes their pieces and weight out of the lot with a
 *    guarded atomic update (so remaining can never go negative and a retry can never deduct twice), puts the pieces into normal
 *    branch stock (InventoryService, type BULK_IN) and writes a linked history row.
 *  - Nothing is deducted implicitly: ordinary "add stock" and purchases never touch a lot unless the user picks one.
 */
@Injectable()
export class BulkService {
  constructor(
    @InjectModel(BulkStock.name) private lots: Model<BulkStock>,
    @InjectModel(BulkMovement.name) private moves: Model<BulkMovement>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(Category.name) private categories: Model<Category>,
    @InjectConnection() private conn: Connection,
    private inventory: InventoryService, private productsSvc: ProductsService, private numbering: NumberingService, private branches: BranchesService,
  ) {}

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new NotFoundException('Not found');
  }
  private view(l: any) { const o = l.toJSON ? l.toJSON() : l; return { ...o, remainingGrams: o.remainingNetMg / 1000, netGrams: o.netMg / 1000 }; }

  // ---------- create ----------
  /** Manual entry from the Stock page (own transaction). */
  async create(dto: CreateBulkDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId);
    const seen = async (requestId: string) => { const l: any = await this.lots.findOne({ requestId }); return l && { ...this.view(l), savedEarlierAt: l.createdAt }; };
    return once<any>(dto.requestId, seen, () => this.conn.transaction(async session => this.view(await this.createLot({ ...dto }, user, session, { kind: 'MANUAL' }, dto.note, dto.requestId))));
  }

  /** Creates the lot + its OPENING history row inside the caller's transaction (also used by supplier purchases). */
  async createLot(i: BulkLotFieldsDto & { branchId: string }, user: AuthUser, session: ClientSession, source: LotSource, note?: string, requestId?: string) {
    await this.branches.assertAllExist([i.branchId]);
    if (!(await this.categories.exists({ _id: i.categoryId, parentId: null, active: true }))) throw new BadRequestException('Unknown category');
    const purity = lotPurity(i);
    if (i.grossMg !== undefined && i.grossMg < i.netMg) throw new BadRequestException('Gross weight cannot be less than net weight');
    const lotNo = await this.numbering.next(i.branchId, 'BK', session);
    const [lot] = await this.lots.create([{ lotNo, branchId: oid(i.branchId), metal: i.metal, karat: i.metal === 'GOLD' ? i.karat : undefined, purityPct: purity, categoryId: oid(i.categoryId),
      description: i.description, pieces: i.pieces, netMg: i.netMg, grossMg: i.grossMg, remainingPieces: i.pieces, remainingNetMg: i.netMg, remainingGrossMg: i.grossMg,
      status: 'OPEN', source, note, requestId, createdBy: oid(user.id) }], { session });
    await this.moves.create([{ lotId: lot._id, lotNo, branchId: lot.branchId, type: 'OPENING', pieces: i.pieces, netMg: i.netMg, grossMg: i.grossMg,
      remainingPieces: i.pieces, remainingNetMg: i.netMg, note, createdBy: oid(user.id) }], { session });
    return lot;
  }

  // ---------- convert: individual products out of the lot ----------
  async convert(lotId: string, dto: ConvertBulkDto, user: AuthUser) {
    try {
      return await this.conn.transaction(async session => {
        const lot = await this.lots.findById(lotId).session(session);
        if (!lot) throw new NotFoundException('Combined stock not found');
        this.assertBranch(user, lot.branchId);
        const prior = await this.moves.find({ lotId: lot._id, opId: dto.opId, type: 'CONVERT' }).session(session).lean();
        if (prior.length) return { replayed: true, lot: this.view(lot), items: prior };               // same request again: nothing is deducted twice
        if (lot.status !== 'OPEN') throw new BadRequestException(`${lot.lotNo} is ${lot.status === 'CONSUMED' ? 'fully used' : 'void'}`);

        const done: any[] = [];
        for (const [itemNo, it] of dto.items.entries()) {
          if (!!it.productId === !!it.newProduct) throw new BadRequestException('Each item needs either an existing product or the details of a new one');
          const product: any = it.productId ? await this.products.findById(it.productId).session(session) : await this.productsSvc.create({ ...(lot.source?.supplierId && { supplierId: lot.source.supplierId }), ...it.newProduct! }, user.id, session);   // a lot from a purchase knows its vendor
          if (!product) throw new NotFoundException('Product not found');
          this.assertMatches(lot, product);
          const n = it.pieces, { upd, w, gross } = await this.deduct(lot, product, n, session);
          const { movement } = await this.inventory.move({ productId: String(product._id), branchId: String(lot.branchId), type: 'BULK_IN', qty: n, refType: 'BULK', refId: String(lot._id),
            note: `From ${lot.lotNo}`, actorId: user.id }, session);
          const [row] = await this.moves.create([{ lotId: lot._id, lotNo: lot.lotNo, branchId: lot.branchId, type: 'CONVERT', pieces: -n, netMg: -w, grossMg: gross !== undefined ? -gross : undefined,
            remainingPieces: upd.remainingPieces, remainingNetMg: upd.remainingNetMg, productId: product._id, sku: product.sku, productName: product.name, stockMovementId: movement._id,
            opId: dto.opId, itemNo, note: dto.note, createdBy: oid(user.id) }], { session });
          done.push(row);
        }
        const cur = await this.lots.findById(lot._id).session(session);
        if (cur && cur.remainingPieces === 0 && cur.remainingNetMg === 0) { cur.status = 'CONSUMED'; await this.lots.updateOne({ _id: cur._id }, { $set: { status: 'CONSUMED' } }, { session }); }
        return { replayed: false, lot: this.view(cur), items: done };
      });
    } catch (e: any) {
      if (e?.code === 11000) {                                   // the same opId raced in a parallel request and won
        const again = await this.moves.find({ lotId: oid(lotId), opId: dto.opId, type: 'CONVERT' }).lean();
        if (again.length) return { replayed: true, lot: this.view(await this.lots.findById(lotId)), items: again };
        throw e;
      }
      throw e;
    }
  }

  /** Takes pieces and their weight out of the lot, never more than is left. */
  private async deduct(lot: any, product: any, n: number, session: ClientSession) {
    const w = n * product.netMg, gross = lot.remainingGrossMg !== undefined && lot.remainingGrossMg !== null ? n * product.grossMg : undefined;
    const upd = await this.lots.findOneAndUpdate({ _id: lot._id, status: 'OPEN', remainingPieces: { $gte: n }, remainingNetMg: { $gte: w }, ...(gross !== undefined && { remainingGrossMg: { $gte: gross } }) },
      { $inc: { remainingPieces: -n, remainingNetMg: -w, ...(gross !== undefined && { remainingGrossMg: -gross }) } }, { new: true, session });
    if (!upd) {
      const cur = await this.lots.findById(lot._id).session(session);
      throw new BadRequestException(`${product.sku}: ${n} piece${n > 1 ? 's' : ''} (${g3(w)}) is more than is left in ${lot.lotNo} — ${cur?.remainingPieces ?? 0} piece(s), ${g3(cur?.remainingNetMg ?? 0)}. `
        + 'Check the weights, or ask an admin to correct the combined stock.');
    }
    return { upd, w, gross };
  }

  /** The pieces and the weight of one CONVERT row go back into the lot. */
  private async putBack(r: any, reason: string, user: AuthUser, session: ClientSession) {
    const upd = await this.lots.findOneAndUpdate({ _id: r.lotId, status: { $ne: 'VOID' } },
      { $inc: { remainingPieces: -r.pieces, remainingNetMg: -r.netMg, ...(r.grossMg !== undefined && r.grossMg !== null && { remainingGrossMg: -r.grossMg }) }, $set: { status: 'OPEN' } }, { new: true, session });
    if (!upd) throw new BadRequestException('This combined stock is void');
    try {
      await this.moves.create([{ lotId: upd._id, lotNo: upd.lotNo, branchId: upd.branchId, type: 'UNDO_CONVERT', pieces: -r.pieces, netMg: -r.netMg, grossMg: r.grossMg ? -r.grossMg : undefined,
        remainingPieces: upd.remainingPieces, remainingNetMg: upd.remainingNetMg, productId: r.productId, sku: r.sku, productName: r.productName, undoOf: r._id, opId: r.opId, note: reason, createdBy: oid(user.id) }], { session });
    } catch (e: any) { if (e?.code === 11000) throw new BadRequestException('This conversion was already undone'); throw e; }
  }

  // ---------- an item that was typed on a bill turned out to be from this lot (ItemSourceService) ----------
  /** Its pieces were counted in and out on the bill, so only the lot changes. The category may differ: the item has none of its own yet. */
  async takeSold(lotId: string, product: any, n: number, opId: string, note: string, user: AuthUser, session: ClientSession, soldAt: string) {
    const lot = await this.lots.findById(lotId).session(session);
    if (!lot) throw new NotFoundException('Combined stock not found');
    this.assertBranch(user, lot.branchId);
    if (String(lot.branchId) !== soldAt) throw new BadRequestException(`${lot.lotNo} belongs to another branch than the one that sold ${product.sku}`);
    if (lot.status !== 'OPEN') throw new BadRequestException(`${lot.lotNo} is ${lot.status === 'CONSUMED' ? 'fully used' : 'void'}`);
    this.assertMatches(lot, product, false);
    const { upd, w, gross } = await this.deduct(lot, product, n, session);
    await this.moves.create([{ lotId: lot._id, lotNo: lot.lotNo, branchId: lot.branchId, type: 'CONVERT', pieces: -n, netMg: -w, grossMg: gross !== undefined ? -gross : undefined,
      remainingPieces: upd.remainingPieces, remainingNetMg: upd.remainingNetMg, productId: product._id, sku: product.sku, productName: product.name, opId, itemNo: 0, note, createdBy: oid(user.id) }], { session });
    if (upd.remainingPieces === 0 && upd.remainingNetMg === 0) await this.lots.updateOne({ _id: lot._id }, { $set: { status: 'CONSUMED' } }, { session });
    return lot;
  }
  async putSoldBack(lotId: any, opId: string, user: AuthUser, session: ClientSession) {
    const r = await this.moves.findOne({ lotId: oid(lotId), opId, type: 'CONVERT' }).session(session).lean();
    if (r) await this.putBack(r, 'The source of the item was changed', user, session);
  }

  /** The piece must be the same kind of stock as the lot: metal, purity and category. */
  private assertMatches(lot: any, p: any, category = true) {
    const bad = (what: string) => { throw new BadRequestException(`${p.sku} is not ${what} of ${lot.lotNo}, so it cannot be taken from it`); };
    if (p.metal !== lot.metal) bad('the same metal');
    if (lot.metal === 'GOLD' && p.karat !== lot.karat) bad(`${lot.karat}K like the gold`);
    if (lot.metal === 'SILVER' && Math.abs((p.purityPct ?? 0) - lot.purityPct) > 0.01) bad('the same purity');
    if (category && String(p.categoryId) !== String(lot.categoryId)) bad('in the same category');
    if (!(p.netMg > 0)) throw new BadRequestException(`${p.sku} has no net weight`);
  }

  // ---------- owner: close the last bit of weight that is left after all pieces were itemised ----------
  async closeWithVariance(lotId: string, dto: CloseBulkDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const lot = await this.lots.findById(lotId).session(session);
      if (!lot) throw new NotFoundException('Combined stock not found');
      this.assertBranch(user, lot.branchId);
      if (lot.remainingPieces !== 0) throw new BadRequestException(`${lot.remainingPieces} piece(s) are still left in ${lot.lotNo}. Add them as items first.`);
      if (lot.status !== 'OPEN') throw new BadRequestException(`${lot.lotNo} is already closed`);
      const leftNet = lot.remainingNetMg, leftGross = lot.remainingGrossMg;      // what is written off, taken before the update
      const upd = await this.lots.findOneAndUpdate({ _id: lot._id, status: 'OPEN', remainingPieces: 0 },
        { $set: { status: 'CONSUMED', remainingNetMg: 0, ...(lot.remainingGrossMg !== undefined && lot.remainingGrossMg !== null && { remainingGrossMg: 0 }) } }, { new: true, session });
      if (!upd) throw new BadRequestException('Combined stock changed while closing. Please try again.');
      await this.moves.create([{ lotId: lot._id, lotNo: lot.lotNo, branchId: lot.branchId, type: 'VARIANCE', pieces: 0, netMg: -leftNet,
        grossMg: leftGross ? -leftGross : undefined, remainingPieces: 0, remainingNetMg: 0, note: dto.reason, createdBy: oid(user.id) }], { session });
      return this.view(upd);
    });
  }

  // ---------- admin ----------
  /** Void a lot nobody has used. */
  voidLot(lotId: string, dto: VoidBulkDto, user: AuthUser, session?: ClientSession) {
    const run = async (s: ClientSession) => {
      const lot = await this.lots.findById(lotId).session(s);
      if (!lot) throw new NotFoundException('Combined stock not found');
      const upd = await this.lots.findOneAndUpdate({ _id: lot._id, status: 'OPEN', remainingPieces: lot.pieces, remainingNetMg: lot.netMg },
        { $set: { status: 'VOID', remainingPieces: 0, remainingNetMg: 0, ...(lot.remainingGrossMg !== undefined && lot.remainingGrossMg !== null && { remainingGrossMg: 0 }) } }, { new: true, session: s });
      if (!upd) throw new BadRequestException(`${lot.lotNo} has already been used (or closed) and cannot be voided. Undo its items first.`);
      await this.moves.create([{ lotId: lot._id, lotNo: lot.lotNo, branchId: lot.branchId, type: 'VOID', pieces: -lot.pieces, netMg: -lot.netMg, grossMg: lot.grossMg ? -lot.grossMg : undefined,
        remainingPieces: 0, remainingNetMg: 0, note: dto.reason, createdBy: oid(user.id) }], { session: s });
      return this.view(upd);
    };
    return session ? run(session) : this.conn.transaction(run);
  }

  /** Cancelling a purchase takes its combined lot back — only if untouched. */
  async voidForPurchase(lotId: string, purchaseId: string, user: AuthUser, session: ClientSession) {
    const lot = await this.lots.findById(lotId).session(session);
    if (!lot || lot.source?.purchaseId !== String(purchaseId)) throw new BadRequestException('Combined stock of this purchase not found');
    try { return await this.voidLot(lotId, { reason: 'Purchase cancelled' }, user, session); }
    catch { throw new BadRequestException(`Cannot cancel: combined stock ${lot.lotNo} from this purchase has already been used. Undo its items first.`); }
  }

  /** Put an itemised conversion back: stock is taken back from the branch (only if still unsold) and the pieces/weight return to the lot. */
  undoConvert(lotId: string, dto: UndoConvertDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const rows = await this.moves.find({ lotId: oid(lotId), opId: dto.opId, type: 'CONVERT' }).session(session).lean();
      if (!rows.length) throw new NotFoundException('That conversion was not found');
      const typed = rows.find(r => !r.stockMovementId);
      if (typed) throw new BadRequestException(`${typed.sku} was typed on a bill. Change where it came from on its product page.`);
      for (const r of rows) {
        try { await this.inventory.move({ productId: String(r.productId), branchId: String(r.branchId), type: 'ADJUST', qty: r.pieces, refType: 'BULK', refId: lotId,
          note: `Undo conversion from ${r.lotNo}: ${dto.reason}`, actorId: user.id }, session); }
        catch (e: any) { throw new BadRequestException(`${r.sku} was already sold or moved, so this conversion cannot be undone.`); }
        await this.putBack(r, dto.reason, user, session);
      }
      return this.view(await this.lots.findById(lotId).session(session));
    });
  }

  /** Admin correction of what is left in a lot (e.g. the entered weight was wrong). Cannot go below zero. */
  adjust(lotId: string, dto: AdjustBulkDto, user: AuthUser) {
    return saveOnce(this.conn, `bulk-adjust:${lotId}`, dto, async session => {
      const lot = await this.lots.findById(lotId).session(session);
      if (!lot) throw new NotFoundException('Combined stock not found');
      if (lot.status === 'VOID') throw new BadRequestException('This combined stock is void');
      const upd = await this.lots.findOneAndUpdate({ _id: lot._id, status: { $ne: 'VOID' }, remainingPieces: { $gte: Math.max(0, -dto.pieces) }, remainingNetMg: { $gte: Math.max(0, -dto.netMg) } },
        { $inc: { remainingPieces: dto.pieces, remainingNetMg: dto.netMg } }, { new: true, session });
      if (!upd) throw new BadRequestException('The correction would take more than what is left');
      const status = upd.remainingPieces === 0 && upd.remainingNetMg === 0 ? 'CONSUMED' : 'OPEN';
      await this.lots.updateOne({ _id: upd._id }, { $set: { status } }, { session });
      await this.moves.create([{ lotId: upd._id, lotNo: upd.lotNo, branchId: upd.branchId, type: 'ADJUST', pieces: dto.pieces, netMg: dto.netMg,
        remainingPieces: upd.remainingPieces, remainingNetMg: upd.remainingNetMg, note: dto.reason, createdBy: oid(user.id) }], { session });
      return this.view({ ...upd.toJSON(), status });
    });
  }

  // ---------- reads ----------
  async list(q: BulkListQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.branchId) { this.assertBranch(user, q.branchId); f.branchId = oid(q.branchId); }
    else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.metal) f.metal = q.metal;
    if (q.karat) f.karat = Number(q.karat);
    if (q.categoryId) f.categoryId = oid(q.categoryId);
    if (q.status) f.status = q.status;
    const [items, total] = await Promise.all([this.lots.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.lots.countDocuments(f)]);
    const cats = await this.categories.find({ _id: { $in: [...new Set(items.map(i => String(i.categoryId)))].map(oid) } }).select('name').lean();
    const name = new Map(cats.map(c => [String(c._id), c.name]));
    return { items: items.map(l => ({ ...l, categoryName: name.get(String(l.categoryId)) })), total, page: q.page, limit: q.limit };
  }

  async get(id: string, user: AuthUser) {
    const lot = await this.lots.findById(id).lean();
    if (!lot) throw new NotFoundException('Combined stock not found');
    this.assertBranch(user, lot.branchId);
    const [history, cat, branch] = await Promise.all([this.moves.find({ lotId: lot._id }).sort({ at: 1, _id: 1 }).lean(), this.categories.findById(lot.categoryId).select('name').lean(), this.branches.findOne(String(lot.branchId))]);
    return { ...lot, categoryName: cat?.name, branchName: branch.name, history };
  }
}
