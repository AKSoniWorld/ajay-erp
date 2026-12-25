import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { saveOnce } from '../../common/utils/once';
import { istRange } from '../../common/utils/time';
import { BranchesService } from '../branches/branches.service';
import { Product } from '../catalog/product.schema';
import { ProductsService } from '../catalog/products.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../numbering/numbering.service';
import { BuildJewelleryDto, CreateStoneDto, DiamondSummaryQueryDto, JewelleryListQueryDto, StoneListQueryDto } from './dto/diamond.dto';
import { Diamond, DiamondJewellery } from './diamond.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
export const carats = (h: number) => (h / 100).toFixed(2);
interface BillLine { productId: any; qty: number; sku?: string; diamond?: any }

/** One line of text describing stones, for the invoice: "3 diamonds · 0.45 ct · G-H / VS1-VS2 · IGI 123". */
export function describeStones(stones: { kind?: string; gemName?: string; caratHundredths: number; colour?: string; clarity?: string; lab?: string; certNo?: string }[]) {
  const total = stones.reduce((s, x) => s + x.caratHundredths, 0), uniq = (k: 'colour' | 'clarity') => [...new Set(stones.map(s => s[k]).filter(Boolean) as string[])];
  const kind = stones.every(s => s.kind === 'GEMSTONE') ? 'stone' : 'diamond', certs = stones.filter(s => s.certNo).map(s => `${s.lab && s.lab !== 'NONE' ? s.lab + ' ' : ''}${s.certNo}`);
  const c = uniq('colour'), cl = uniq('clarity');
  return [`${stones.length} ${kind}${stones.length === 1 ? '' : 's'}`, `${carats(total)} ct`, [c.join('-'), cl.join('-')].filter(Boolean).join(' / '), ...(certs.length ? [`Cert ${certs.join(', ')}`] : [])].filter(Boolean).join(' · ');
}

/**
 * Diamond jewellery, kept apart from ordinary stock:
 *  - a STONE REGISTER (every stone with its grading, certificate, cost and selling value);
 *  - a jewellery BUILDER that sets stones into a new piece: an ordinary product is made (so stock, tags, HUID and billing all work)
 *    whose stone value is the sum of its stones' selling values — the gold part is priced at the day's rate as usual;
 *  - billing hooks: a sale marks its stones SOLD (once), a credit note puts them back, and the invoice carries the stone details.
 */
@Injectable()
export class DiamondService {
  constructor(
    @InjectModel(Diamond.name) private stones: Model<Diamond>,
    @InjectModel(DiamondJewellery.name) private pieces: Model<DiamondJewellery>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectConnection() private conn: Connection,
    private inventory: InventoryService, private productsSvc: ProductsService, private numbering: NumberingService, private branches: BranchesService,
  ) {}

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }
  private scope(user: AuthUser, branchId?: string) {
    if (branchId) { this.assertBranch(user, branchId); return { branchId: oid(branchId) }; }
    return user.role === 'ADMIN' ? {} : { branchId: { $in: user.branchIds.map(oid) } };
  }

  // ---------- stone register ----------
  async createStones(dto: CreateStoneDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]);
    const copies = dto.copies ?? 1;
    if (copies > 1 && dto.certNo) throw new BadRequestException('A certificate number belongs to one stone: enter certified stones one at a time');
    if (dto.kind === 'GEMSTONE' && !dto.gemName) throw new BadRequestException('Say which stone it is (ruby, emerald …)');
    return saveOnce(this.conn, 'stones', dto, async session => {
      const out: any[] = [];
      for (let n = 0; n < copies; n++) {
        const stoneNo = await this.numbering.next(dto.branchId, 'DS', session);
        try {
          const [s] = await this.stones.create([{ stoneNo, branchId: oid(dto.branchId), kind: dto.kind ?? 'DIAMOND', gemName: dto.gemName, shape: dto.shape, caratHundredths: dto.caratHundredths, colour: dto.colour, clarity: dto.clarity,
            cut: dto.cut, lab: dto.lab ?? 'NONE', certNo: dto.certNo?.toUpperCase(), costPaise: dto.costPaise, pricePaise: dto.pricePaise, status: 'IN_STOCK', note: dto.note, createdBy: oid(user.id),
            events: [{ type: 'ADDED', at: new Date(), by: user.id }] }], { session });
          out.push(s);
        } catch (e: any) { if (e?.code === 11000) throw new ConflictException('That certificate number is already registered'); throw e; }
      }
      return out;
    });
  }

  async listStones(q: StoneListQueryDto, user: AuthUser) {
    const f: Record<string, any> = { ...this.scope(user, q.branchId) };
    if (q.status) f.status = q.status; if (q.shape) f.shape = q.shape;
    if (q.q) { const r = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); f.$or = [{ stoneNo: r }, { certNo: r }]; }
    const [items, total] = await Promise.all([this.stones.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.stones.countDocuments(f)]);
    return { items, total, page: q.page, limit: q.limit };
  }

  async getStone(id: string, user: AuthUser) {
    const s = await this.stones.findById(id).lean();
    if (!s) throw new NotFoundException('Stone not found');
    this.assertBranch(user, s.branchId); return s;
  }

  /** Re-price a stone. If it is already set in an unsold piece, the piece's stone value follows. */
  updatePrice(id: string, pricePaise: number, user: AuthUser) {
    return this.conn.transaction(async session => {
      const s = await this.stones.findById(id).session(session);
      if (!s) throw new NotFoundException('Stone not found');
      this.assertBranch(user, s.branchId);
      if (s.status !== 'IN_STOCK' && s.status !== 'SET') throw new BadRequestException(`A ${s.status === 'SOLD' ? 'sold' : 'voided'} stone cannot be re-priced`);
      s.pricePaise = pricePaise; await this.stones.updateOne({ _id: s._id, status: s.status }, { $set: { pricePaise } }, { session });
      if (s.status === 'SET' && s.setInProductId) {
        const piece = await this.pieces.findOne({ productId: s.setInProductId, status: 'ACTIVE' }).session(session);
        if (piece) { const all = await this.stones.find({ _id: { $in: piece.stoneIds } }).session(session).lean(), value = all.reduce((t, x) => t + x.pricePaise, 0);
          await this.pieces.updateOne({ _id: piece._id }, { $set: { stoneValuePaise: value } }, { session }); await this.products.updateOne({ _id: piece.productId }, { $set: { stoneValuePaise: value } }, { session }); }
      }
      return { ...s.toJSON(), pricePaise };
    });
  }

  async voidStone(id: string, reason: string, user: AuthUser) {
    const s = await this.getStone(id, user);
    const upd = await this.stones.findOneAndUpdate({ _id: s._id, status: 'IN_STOCK' }, { $set: { status: 'VOID', note: reason }, $push: { events: { type: 'VOID', at: new Date(), by: user.id, note: reason } } }, { new: true });
    if (!upd) throw new BadRequestException('Only a stone that is in stock (not set or sold) can be voided');
    return upd;
  }

  // ---------- jewellery ----------
  /** Set stones into a new piece: product + one piece of stock + the stones marked SET, all in one step. */
  async build(dto: BuildJewelleryDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]);
    if (new Set(dto.stoneIds).size !== dto.stoneIds.length) throw new BadRequestException('The same stone is listed twice');
    if (dto.netMg > dto.grossMg) throw new BadRequestException('Net weight cannot exceed gross weight');
    return this.conn.transaction(async session => {
      const found = await this.stones.find({ _id: { $in: dto.stoneIds.map(oid) } }).session(session).lean();
      if (found.length !== dto.stoneIds.length) throw new NotFoundException('A stone was not found');
      for (const s of found) {
        if (String(s.branchId) !== dto.branchId) throw new BadRequestException(`${s.stoneNo} is at another branch`);
        if (s.status !== 'IN_STOCK') throw new BadRequestException(`${s.stoneNo} is not in stock (${s.status === 'SET' ? 'already set in a piece' : s.status === 'SOLD' ? 'sold' : 'void'})`);
      }
      const value = found.reduce((t, s) => t + s.pricePaise, 0), cost = found.reduce((t, s) => t + s.costPaise, 0);
      const product: any = await this.productsSvc.create({ name: dto.name, categoryId: dto.categoryId, subcategoryId: dto.subcategoryId, metal: dto.metal, karat: dto.karat, purityPct: dto.purityPct,
        grossMg: dto.grossMg, netMg: dto.netMg, makingType: dto.makingType ?? 'PER_GRAM', makingValue: dto.makingValue ?? 0, stoneValuePaise: value, huidRequired: dto.huidRequired } as any, user.id, session);
      await this.inventory.move({ productId: String(product._id), branchId: dto.branchId, type: 'OPENING', qty: 1, refType: 'DIAMOND', note: `Diamond jewellery: ${found.length} stone(s)`, actorId: user.id }, session);
      for (const s of found) {
        const upd = await this.stones.findOneAndUpdate({ _id: s._id, status: 'IN_STOCK', branchId: oid(dto.branchId) }, { $set: { status: 'SET', setInProductId: product._id }, $push: { events: { type: 'SET', at: new Date(), ref: product.sku, by: user.id } } }, { new: true, session });
        if (!upd) throw new ConflictException(`${s.stoneNo} was just used by someone else`);
      }
      const [piece] = await this.pieces.create([{ productId: product._id, branchId: oid(dto.branchId), stoneIds: found.map(s => s._id), stoneValuePaise: value, stoneCostPaise: cost, designNo: dto.designNo, status: 'ACTIVE', createdBy: oid(user.id) }], { session });
      return { product, piece, stoneValuePaise: value, stoneCostPaise: cost };
    });
  }

  async listJewellery(q: JewelleryListQueryDto, user: AuthUser) {
    const f: Record<string, any> = { ...this.scope(user, q.branchId) }; if (q.status) f.status = q.status;
    const [items, total] = await Promise.all([this.pieces.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.pieces.countDocuments(f)]);
    const prods = await this.products.find({ _id: { $in: items.map(i => i.productId) } }).select('name sku metal karat netMg grossMg active').lean(), by = new Map(prods.map(p => [String(p._id), p]));
    const all = await this.stones.find({ _id: { $in: items.flatMap(i => i.stoneIds) } }).lean(), sm = new Map(all.map(s => [String(s._id), s]));
    return { items: items.map(i => { const st = i.stoneIds.map(id => sm.get(String(id))!).filter(Boolean); return { ...i, product: by.get(String(i.productId)), stones: st, summary: describeStones(st as any),
      sold: st.length > 0 && st.every(s => s.status === 'SOLD') }; }), total, page: q.page, limit: q.limit };
  }

  /** Take an unsold piece apart: its stock is removed, the stones return to the register. */
  dismantle(productId: string, reason: string, user: AuthUser) {
    return this.conn.transaction(async session => {
      const piece = await this.pieces.findOne({ productId: oid(productId), status: 'ACTIVE' }).session(session);
      if (!piece) throw new NotFoundException('No active diamond piece for that product');
      this.assertBranch(user, piece.branchId);
      try { await this.inventory.move({ productId, branchId: String(piece.branchId), type: 'ADJUST', qty: -1, refType: 'DIAMOND', note: `Dismantled: ${reason}`, actorId: user.id }, session); }
      catch { throw new BadRequestException('This piece is not in stock any more (it may have been sold), so it cannot be taken apart.'); }
      for (const id of piece.stoneIds) {
        const upd = await this.stones.findOneAndUpdate({ _id: id, status: 'SET', setInProductId: piece.productId }, { $set: { status: 'IN_STOCK' }, $unset: { setInProductId: 1 }, $push: { events: { type: 'DISMANTLED', at: new Date(), by: user.id, note: reason } } }, { new: true, session });
        if (!upd) throw new ConflictException('A stone of this piece is no longer set in it');
      }
      await this.pieces.updateOne({ _id: piece._id }, { $set: { status: 'DISMANTLED', dismantleReason: reason } }, { session });
      await this.products.updateOne({ _id: piece.productId }, { $set: { active: false } }, { session });
      return { ok: true, stonesReturned: piece.stoneIds.length };
    });
  }

  // ---------- billing hooks ----------
  /** At pricing time: a diamond piece is sold one at a time, its stones must still be set in it; the stone details are copied onto the line. */
  async attach(lines: BillLine[], session?: ClientSession) {
    const ids = lines.map(l => oid(l.productId)); if (!ids.length) return;
    const pcs = await this.pieces.find({ productId: { $in: ids }, status: 'ACTIVE' }).session(session ?? null).lean();
    if (!pcs.length) return;
    for (const l of lines) {
      const p = pcs.find(x => String(x.productId) === String(l.productId)); if (!p) continue;
      if (l.qty !== 1) throw new BadRequestException(`${l.sku ?? 'A diamond piece'} is a single piece: quantity must be 1`);
      const st = await this.stones.find({ _id: { $in: p.stoneIds } }).session(session ?? null).lean();
      const bad = st.find(s => s.status !== 'SET');
      if (bad) throw new BadRequestException(`${l.sku ?? 'This piece'}: stone ${bad.stoneNo} is ${bad.status === 'SOLD' ? 'already sold' : 'not set in it'}. The piece cannot be billed.`);
      l.diamond = { pieceId: String(p._id), count: st.length, caratHundredths: st.reduce((t, s) => t + s.caratHundredths, 0), summary: describeStones(st as any),
        stones: st.map(s => ({ stoneNo: s.stoneNo, kind: s.kind, gemName: s.gemName, shape: s.shape, caratHundredths: s.caratHundredths, colour: s.colour, clarity: s.clarity, cut: s.cut, lab: s.lab, certNo: s.certNo })) };
    }
  }

  /** Inside the finalize transaction: the stones of every diamond piece sold go SET → SOLD, once. */
  async markSold(lines: BillLine[], ctx: { invoiceId: string; invoiceNumber: string; userId: string }, session: ClientSession) {
    const now = new Date();
    for (const l of lines) {
      if (!l.diamond) continue;
      for (const s of l.diamond.stones as { stoneNo: string }[]) {
        const upd = await this.stones.findOneAndUpdate({ stoneNo: s.stoneNo, status: 'SET', setInProductId: oid(l.productId) }, { $set: { status: 'SOLD', invoiceId: oid(ctx.invoiceId), invoiceNumber: ctx.invoiceNumber, soldAt: now },
          $push: { events: { type: 'SOLD', at: now, ref: ctx.invoiceNumber, by: ctx.userId } } }, { new: true, session });
        if (!upd) throw new ConflictException(`Stone ${s.stoneNo} was already sold or changed. Please check the piece.`);
      }
    }
  }

  /** A credit note brings a piece back: its stones return to "set in the piece". `productIds` = the pieces that came back. */
  async release(invoiceId: string, creditNoteNumber: string, userId: string, session: ClientSession, productIds: string[]) {
    const now = new Date();
    for (const s of await this.stones.find({ invoiceId: oid(invoiceId), status: 'SOLD', setInProductId: { $in: productIds.map(oid) } }).session(session))
      await this.stones.updateOne({ _id: s._id }, { $set: { status: 'SET' }, $unset: { invoiceId: 1, invoiceNumber: 1, soldAt: 1 }, $push: { events: { type: 'RETURNED', at: now, ref: creditNoteNumber, by: userId } } }, { session });
  }

  // ---------- summary ----------
  async summary(q: DiamondSummaryQueryDto, user: AuthUser) {
    const f = this.scope(user, q.branchId), all = await this.stones.find(f).select('status caratHundredths costPaise pricePaise soldAt').lean();
    const zero = () => ({ count: 0, caratHundredths: 0, costPaise: 0, pricePaise: 0 }), byStatus: Record<string, ReturnType<typeof zero>> = { IN_STOCK: zero(), SET: zero(), SOLD: zero() };
    for (const s of all) { const b = byStatus[s.status]; if (!b) continue; b.count++; b.caratHundredths += s.caratHundredths; b.costPaise += s.costPaise; b.pricePaise += s.pricePaise; }
    const r = istRange(q.from, q.to), sold = all.filter(s => s.status === 'SOLD' && s.soldAt && (!r.valid || (s.soldAt >= r.from && s.soldAt < r.to)));
    const sp = sold.reduce((t, s) => ({ count: t.count + 1, caratHundredths: t.caratHundredths + s.caratHundredths, costPaise: t.costPaise + s.costPaise, pricePaise: t.pricePaise + s.pricePaise }), zero());
    const [active, dismantled] = await Promise.all([this.pieces.countDocuments({ ...f, status: 'ACTIVE' }), this.pieces.countDocuments({ ...f, status: 'DISMANTLED' })]);
    return { byStatus, jewellery: { active, dismantled }, soldInPeriod: { ...sp, marginPaise: sp.pricePaise - sp.costPaise, from: r.valid ? r.fromStr : undefined, to: r.valid ? r.toStr : undefined } };
  }
}
