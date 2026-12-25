import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Product } from '../catalog/product.schema';
import { BranchStock } from '../inventory/stock.schema';
import { HuidListQueryDto, RegisterHuidDto } from './dto/huid.dto';
import { Huid } from './huid.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
export const normHuid = (h: string) => h.trim().toUpperCase();
interface BillLine { sku: string; name?: string; productId: any; qty: number; huidRequired?: boolean; huids?: string[]; newItem?: unknown }

/**
 * HUID (hallmark unique id) register.
 *  - Staff register the HUIDs of pieces they hold (never more than the stock they hold for that product).
 *  - A product marked "HUID required" cannot be billed without one HUID per piece; the bill stores them and prints them.
 *  - Finalizing the bill marks each HUID SOLD with a guarded update (one HUID can be sold once); a credit note puts it back in stock.
 */
@Injectable()
export class HuidService {
  constructor(
    @InjectModel(Huid.name) private model: Model<Huid>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(BranchStock.name) private stock: Model<BranchStock>,
    @InjectConnection() private conn: Connection,
  ) {}

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }

  async register(dto: RegisterHuidDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId);
    return this.conn.transaction(session => this.registerIn(dto, user.id, session));
  }

  /** The same inside another transaction, such as a new product. The caller has checked that the user may use this branch. */
  async registerIn(dto: RegisterHuidDto, userId: string, session: ClientSession) {
    const list = dto.huids.map(normHuid);
    if (new Set(list).size !== list.length) throw new BadRequestException('The same HUID is listed twice');
    const p = await this.products.findById(dto.productId).session(session).lean();
    if (!p) throw new NotFoundException('Product not found');
    if (p.metal === 'DIAMOND') throw new BadRequestException('HUID applies to gold and silver items');
    // a HUID of this item that is still recorded at another branch: the piece is here now, so its HUID comes here too
    const have = await this.model.find({ huid: { $in: list } }).session(session).lean();
    const elsewhere = have.filter(h => String(h.productId) === String(p._id) && h.status === 'IN_STOCK' && String(h.branchId) !== dto.branchId);
    const taken = have.filter(h => !elsewhere.includes(h));
    if (taken.length) throw new ConflictException(`Already registered: ${taken.map(h => h.huid).join(', ')}`);
    if (elsewhere.length) await this.takeOver(p, elsewhere, dto.branchId, userId, session);
    const fresh = list.filter(h => !elsewhere.some(e => e.huid === h));
    if (!fresh.length) return elsewhere;
    // never more HUIDs than pieces held: otherwise a HUID could be sold for a piece that does not exist
    const held = (await this.stock.aggregate([{ $match: { productId: p._id, qty: { $gt: 0 } } }, { $group: { _id: null, qty: { $sum: '$qty' } } }]).session(session))[0]?.qty ?? 0;
    const inStock = await this.model.countDocuments({ productId: p._id, status: 'IN_STOCK' }).session(session);
    if (inStock + fresh.length > held) throw new BadRequestException(`${p.sku}: ${held} piece(s) in stock, ${inStock} already have a HUID — cannot add ${fresh.length} more`);
    const now = new Date();
    const docs = await this.model.create(fresh.map(h => ({ huid: h, productId: p._id, branchId: oid(dto.branchId), status: 'IN_STOCK', createdBy: oid(userId), events: [{ type: 'REGISTERED', at: now, by: userId }] })), { session, ordered: true });
    return docs;
  }

  /** Pieces that reached this branch before HUIDs moved with transfers: only as many as this branch holds without a HUID. */
  private async takeOver(p: any, rows: any[], branchId: string, userId: string, session: ClientSession) {
    const held = (await this.stock.findOne({ productId: p._id, branchId: oid(branchId) }).session(session).lean())?.qty ?? 0;
    const here = await this.model.countDocuments({ productId: p._id, branchId: oid(branchId), status: 'IN_STOCK' }).session(session);
    if (here + rows.length > held)
      throw new BadRequestException(`${rows.map(r => r.huid).join(', ')}: recorded at another branch, and this branch has ${held} piece(s) of ${p.sku} with ${here} HUID(s). Transfer the piece here first.`);
    for (const r of rows)
      await this.model.updateOne({ _id: r._id }, { $set: { branchId: oid(branchId) }, $push: { events: { type: 'MOVED_HERE', at: new Date(), by: userId } } }, { session });
  }

  // ---------- used by branch transfers ----------
  /**
   * Which HUIDs go with the pieces that are being sent. Nothing has to be chosen when all pieces go, or when none here has a HUID.
   * `onHand` is the stock at the sending branch before they leave.
   */
  async forTransfer(i: { productId: any; sku: string; qty: number; huidRequired?: boolean }, fromBranchId: any, onHand: number, chosen: string[] | undefined, session: ClientSession): Promise<string[]> {
    const here = (await this.model.find({ productId: oid(i.productId), branchId: oid(fromBranchId), status: 'IN_STOCK' }).session(session).lean()).map(h => h.huid);
    const mustGo = Math.min(i.qty, Math.max(0, here.length - Math.max(0, onHand - i.qty)));     // more HUIDs than pieces cannot stay behind
    if (!chosen) {
      if (mustGo === here.length) return here;
      throw new BadRequestException(`${i.sku}: choose which HUIDs go with the ${i.qty} piece(s) being sent`);
    }
    const list = chosen.map(normHuid), least = i.huidRequired ? Math.min(i.qty, here.length) : mustGo;
    if (new Set(list).size !== list.length) throw new BadRequestException(`${i.sku}: the same HUID is chosen twice`);
    const wrong = list.filter(h => !here.includes(h));
    if (wrong.length) throw new BadRequestException(`${i.sku}: ${wrong.join(', ')} is not in stock at the sending branch`);
    if (list.length > i.qty) throw new BadRequestException(`${i.sku}: more HUIDs than pieces`);
    if (list.length < least) throw new BadRequestException(`${i.sku}: choose at least ${least} HUID(s) for the ${i.qty} piece(s) being sent`);
    return list;
  }
  async send(huids: string[], transferNo: string, userId: string, session: ClientSession) {
    for (const h of huids) {
      const r = await this.model.findOneAndUpdate({ huid: h, status: 'IN_STOCK' }, { $set: { status: 'IN_TRANSIT' }, $push: { events: { type: 'SENT', at: new Date(), ref: transferNo, by: userId } } }, { new: true, session });
      if (!r) throw new ConflictException(`HUID ${h} was already sold or is no longer available`);
    }
  }
  async arrive(huids: string[], toBranchId: any, transferNo: string, userId: string, session: ClientSession, event = 'RECEIVED') {
    for (const h of huids)
      await this.model.findOneAndUpdate({ huid: h, status: 'IN_TRANSIT' }, { $set: { status: 'IN_STOCK', branchId: oid(toBranchId) }, $push: { events: { type: event, at: new Date(), ref: transferNo, by: userId } } }, { new: true, session });
  }

  /** The piece was sold at another branch as an item that was typed on a bill: its HUID belongs to that item now. It is sold, or in stock there when it already came back. */
  async toSoldItem(huids: string[], i: { productId: any; branchId: any; invoiceId?: any; invoiceNumber?: string }, transferNo: string, userId: string, session: ClientSession) {
    if (!huids.length) return;
    const back = ((await this.stock.findOne({ productId: oid(i.productId), branchId: oid(i.branchId) }).session(session).lean())?.qty ?? 0) > 0, now = new Date();
    for (const h of huids) {
      const r = await this.model.findOneAndUpdate({ huid: h, status: 'IN_STOCK' }, { $set: { productId: oid(i.productId), branchId: oid(i.branchId), status: back ? 'IN_STOCK' : 'SOLD', ...(!back && i.invoiceId && { invoiceId: oid(i.invoiceId), invoiceNumber: i.invoiceNumber, soldAt: now }) },
        $push: { events: { type: 'SOLD', at: now, ref: i.invoiceNumber ?? transferNo, by: userId, note: transferNo } } }, { new: true, session });
      if (!r) throw new ConflictException(`HUID ${h} was already sold or is no longer available`);
    }
  }
  /** That was wrong: the HUID goes back to its own item and branch. */
  async backFromSoldItem(huids: string[], productId: any, branchId: any, transferNo: string, userId: string, session: ClientSession) {
    for (const h of huids)
      await this.model.updateOne({ huid: h }, { $set: { productId: oid(productId), branchId: oid(branchId), status: 'IN_STOCK' }, $unset: { invoiceId: 1, invoiceNumber: 1, soldAt: 1 }, $push: { events: { type: 'CAME_BACK', at: new Date(), ref: transferNo, by: userId } } }, { session });
  }

  async list(q: HuidListQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.productId) f.productId = oid(q.productId);
    if (q.branchId) { this.assertBranch(user, q.branchId); f.branchId = oid(q.branchId); }
    else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.status) f.status = q.status;
    if (q.q) f.huid = new RegExp(q.q.replace(/[^A-Za-z0-9]/g, ''), 'i');
    const [items, total] = await Promise.all([this.model.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.model.countDocuments(f)]);
    return { items, total, page: q.page, limit: q.limit };
  }

  /** Where is this piece? Product, status, and the invoice it was sold on. */
  async lookup(huid: string, user: AuthUser) {
    const h = await this.model.findOne({ huid: normHuid(huid) }).lean();
    if (!h) throw new NotFoundException('HUID not found');
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(h.branchId))) throw new NotFoundException('HUID not found');
    const p = await this.products.findById(h.productId).select('name sku metal karat netMg').lean();
    return { ...h, product: p };
  }

  async voidHuid(id: string, reason: string, user: AuthUser) {
    const h = await this.model.findOneAndUpdate({ _id: oid(id), status: 'IN_STOCK' }, { $set: { status: 'VOID', note: reason }, $push: { events: { type: 'VOID', at: new Date(), by: user.id, note: reason } } }, { new: true });
    if (!h) throw new BadRequestException('Only a HUID that is in stock can be voided');
    return h;
  }

  // ---------- used by billing ----------
  /** Draft-time check (no writes): HUID-required items need one valid in-stock HUID per piece; any HUID given must be right. */
  async checkLines(lines: BillLine[], session?: ClientSession) {
    const all = lines.flatMap(l => (l.huids ?? []).map(normHuid));
    if (new Set(all).size !== all.length) throw new BadRequestException('The same HUID is on the bill twice');
    for (const l of lines) {
      const given = (l.huids ?? []).map(normHuid);
      if (l.huidRequired && given.length !== l.qty) throw new BadRequestException(`${l.sku}: enter ${l.qty} HUID${l.qty > 1 ? 's' : ''} (one per piece) — ${given.length} given`);
      if (given.length > l.qty) throw new BadRequestException(`${l.sku}: more HUIDs than pieces`);
      if (!given.length) continue;
      const found = await this.model.find({ huid: { $in: given } }).session(session ?? null).lean();
      if (l.newItem) {                                 // not in the system yet: its HUIDs are recorded when the bill is finished
        if (found.length) throw new BadRequestException(`HUID ${found[0].huid} is already in the system. Search for that item instead of typing it in.`);
        continue;
      }
      for (const h of given) {
        const x = found.find(f => f.huid === h);
        if (!x) throw new BadRequestException(`HUID ${h} is not registered`);
        if (String(x.productId) !== String(l.productId)) throw new BadRequestException(`HUID ${h} belongs to a different item than ${l.sku}`);
        if (x.status !== 'IN_STOCK') throw new BadRequestException(`HUID ${h} is ${x.status === 'SOLD' ? `already sold${x.invoiceNumber ? ` (${x.invoiceNumber})` : ''}` : x.status === 'IN_TRANSIT' ? 'on its way to another branch and not received yet' : 'not available'}`);
      }
    }
  }

  /** Inside the finalize transaction: every HUID goes IN_STOCK → SOLD exactly once. */
  async markSold(lines: BillLine[], ctx: { invoiceId: string; invoiceNumber: string; userId: string; branchId?: string }, session: ClientSession) {
    const now = new Date();
    for (const h of lines.flatMap(l => (l.huids ?? []).map(normHuid))) {
      const upd = await this.model.findOneAndUpdate({ huid: h, status: 'IN_STOCK' }, { $set: { status: 'SOLD', invoiceId: oid(ctx.invoiceId), invoiceNumber: ctx.invoiceNumber, soldAt: now, ...(ctx.branchId && { branchId: oid(ctx.branchId) }) },
        $push: { events: { type: 'SOLD', at: now, ref: ctx.invoiceNumber, by: ctx.userId } } }, { new: true, session });
      if (!upd) throw new ConflictException(`HUID ${h} was already sold or is no longer available`);
    }
  }

  /** A credit note brings pieces back: their HUIDs return to stock. `huids` = only these, when a part of the bill came back. */
  async release(invoiceId: string, creditNoteNumber: string, userId: string, session: ClientSession, huids?: string[]) {
    const now = new Date();
    for (const h of await this.model.find({ invoiceId: oid(invoiceId), status: 'SOLD', ...(huids && { huid: { $in: huids.map(normHuid) } }) }).session(session))
      await this.model.updateOne({ _id: h._id }, { $set: { status: 'IN_STOCK' }, $unset: { invoiceId: 1, invoiceNumber: 1, soldAt: 1 }, $push: { events: { type: 'RETURNED', at: now, ref: creditNoteNumber, by: userId } } }, { session });
  }
}
