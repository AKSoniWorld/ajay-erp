import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { Product } from '../catalog/product.schema';
import { HuidService } from '../huid/huid.service';
import { InventoryService } from '../inventory/inventory.service';
import { NumberingService } from '../numbering/numbering.service';
import { CreateTransferDto, DispatchDto, TransferHuidsDto, TransferQueryDto } from './dto/transfer.dto';
import { Transfer, TransferStatus } from './transfer.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
/** From before: nothing has left the sending branch yet. */
const BEFORE: TransferStatus[] = ['PENDING', 'APPROVED'];
const has = (u: AuthUser, branchId: any) => u.role === 'ADMIN' || u.branchIds.includes(String(branchId));

/**
 * Between branch owners. The sending branch makes the transfer and hands the goods over: stock leaves it at once.
 * The receiving branch ACCEPTS (stock arrives there) or REJECTS with a reason (stock goes back to the sender). Until then the sender can take it back.
 *   IN_TRANSIT → RECEIVED | REJECTED | CANCELLED
 * HUIDs travel with their pieces: on the way they cannot be sold, and they belong to the receiving branch once it has accepted.
 *
 * PENDING and APPROVED: made before the end of December 2026, when somebody had to approve first. The sending branch can still send or end those.
 * A transfer with `forItem` goes the other way round (see askForSold): there the branch that is said to have given the piece confirms.
 */
@Injectable()
export class TransfersService {
  constructor(
    @InjectModel(Transfer.name) private model: Model<Transfer>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectConnection() private conn: Connection,
    private inventory: InventoryService, private branches: BranchesService, private numbering: NumberingService, private huid: HuidService,
  ) {}

  private async load(id: string, user: AuthUser, session?: ClientSession) {
    const t = await this.model.findById(id).session(session ?? null);
    if (!t || !(has(user, t.fromBranchId) || has(user, t.toBranchId))) throw new NotFoundException('Transfer not found');
    return t;
  }

  /** Guarded status change + history line; fails if the transfer is not in an allowed state. */
  private async transition(id: string, from: TransferStatus[], to: TransferStatus, user: AuthUser,
    set: Record<string, unknown>, note?: string, session?: ClientSession) {
    const t = await this.model.findOneAndUpdate({ _id: id, status: { $in: from } },
      { $set: { status: to, ...set }, $push: { history: { status: to, at: new Date(), by: user.id, ...(note ? { note } : {}) } } },
      { new: true, session });
    if (!t) throw new ConflictException(`Transfer must be ${from.join(' or ')} for this action`);
    return t;
  }

  /** Which HUIDs go with each item. Refuses when it cannot know. */
  private async withHuids(items: any[], fromBranchId: any, chosen: TransferHuidsDto[] | undefined, session: ClientSession) {
    const ids = items.map(i => String(i.productId)), have = await this.inventory.branchQty(String(fromBranchId), ids), out: any[] = [];
    const required = new Set((await this.products.find({ _id: { $in: ids }, huidRequired: true }).session(session).lean()).map(p => String(p._id)));
    for (const i of items) {
      const pid = String(i.productId);
      const huids = await this.huid.forTransfer({ productId: pid, sku: i.sku, qty: i.qty, huidRequired: required.has(pid) }, fromBranchId, have.get(pid) ?? 0, chosen?.find(h => h.productId === pid)?.huids, session);
      out.push({ productId: i.productId, sku: i.sku, name: i.name, qty: i.qty, ...(huids.length && { huids }) });
    }
    return out;
  }

  /** The pieces leave the stock of the sending branch. */
  private async takeOut(t: any, note: string, user: AuthUser, session: ClientSession) {
    for (const i of t.items) {
      try {
        await this.inventory.move({ productId: String(i.productId), branchId: String(t.fromBranchId), type: 'TRANSFER_OUT', qty: -i.qty,
          refType: 'TRANSFER', refId: String(t._id), note, actorId: user.id }, session);
      } catch (e: any) {
        if (e.message === 'Insufficient stock') throw new BadRequestException(`Insufficient stock for ${i.sku} at the source branch`);
        throw e;
      }
    }
  }

  /** The pieces and their HUIDs come into the stock of a branch: the receiving one, or the sending one when they go back. */
  private async putIn(t: any, branchId: any, note: string, user: AuthUser, session: ClientSession, event?: string) {
    for (const i of t.items) {
      await this.inventory.move({ productId: String(i.productId), branchId: String(branchId), type: 'TRANSFER_IN', qty: i.qty,
        refType: 'TRANSFER', refId: String(t._id), note, actorId: user.id }, session);
      await this.huid.arrive(i.huids ?? [], branchId, t.number, user.id, session, event);
    }
  }

  /** The items of a transfer, checked: known, active and in stock at the sending branch. */
  private async readItems(fromBranchId: string, wanted: { productId: string; qty: number }[]) {
    const ids = wanted.map(i => i.productId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each product can appear once; increase qty instead');
    const byId = new Map((await this.products.find({ _id: { $in: ids }, active: true }).lean()).map(p => [String(p._id), p]));
    const have = await this.inventory.branchQty(fromBranchId, ids);
    return wanted.map(i => {
      const p = byId.get(i.productId);
      if (!p) throw new BadRequestException(`Product ${i.productId} not found or inactive`);
      if ((have.get(i.productId) ?? 0) < i.qty) throw new BadRequestException(`Not enough stock of ${p.sku} at the source branch`);
      return { productId: p._id, sku: p.sku, name: p.name, qty: i.qty };
    });
  }

  /** The sending branch makes the transfer: the goods are on their way, and the receiving branch has to accept or reject them. */
  async create(dto: CreateTransferDto, user: AuthUser) {
    if (dto.fromBranchId === dto.toBranchId) throw new BadRequestException('Source and destination must be different branches');
    if (!has(user, dto.fromBranchId)) throw new ForbiddenException('Only the branch that sends the goods can make the transfer');
    await this.branches.assertAllExist([dto.fromBranchId, dto.toBranchId]);
    const wanted = await this.readItems(dto.fromBranchId, dto.items);
    return saveOnce(this.conn, 'transfer', dto, async session => {
      const items = await this.withHuids(wanted, dto.fromBranchId, dto.huids, session), now = new Date();
      const number = await this.numbering.next(dto.fromBranchId, 'TR', session);
      const [t] = await this.model.create([{
        number, fromBranchId: oid(dto.fromBranchId), toBranchId: oid(dto.toBranchId), items, note: dto.note, status: 'IN_TRANSIT',
        requestedBy: oid(user.id), dispatchedBy: oid(user.id), dispatchedAt: now, history: [{ status: 'IN_TRANSIT', at: now, by: user.id, ...(dto.note ? { note: dto.note } : {}) }],
      }] as any[], { session });
      for (const i of items) await this.huid.send(i.huids ?? [], number, user.id, session);
      await this.takeOut(t, number, user, session);
      return t;
    });
  }

  /** Only for a transfer that was still waiting when approvals were taken out: the sending branch hands the goods over now. */
  dispatch(id: string, dto: DispatchDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const cur = await this.load(id, user, session);
      if (cur.forItem) throw new BadRequestException('This piece was already sold: confirm or reject it');
      if (!has(user, cur.fromBranchId)) throw new ForbiddenException('Only the source branch can dispatch');
      if (!BEFORE.includes(cur.status)) throw new ConflictException(`Transfer must be ${BEFORE.join(' or ')} for this action`);
      const items = await this.withHuids(cur.items, cur.fromBranchId, dto.huids, session);
      const t = await this.transition(id, BEFORE, 'IN_TRANSIT', user, { items, dispatchedBy: oid(user.id), dispatchedAt: new Date() }, dto.note, session);
      for (const i of items) await this.huid.send(i.huids ?? [], t.number, user.id, session);
      await this.takeOut(t, t.number, user, session);
      return t;
    });
  }

  /** The receiving branch has the goods: stock enters it now. For a piece that was already sold: its own branch confirms, and stock leaves it now. */
  accept(id: string, dto: DispatchDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const cur = await this.load(id, user, session);
      if (cur.forItem) return this.confirmSold(cur, dto, user, session);
      if (!has(user, cur.toBranchId)) throw new ForbiddenException('Only the receiving branch can accept');
      const t = await this.transition(id, ['IN_TRANSIT'], 'RECEIVED', user, { receivedBy: oid(user.id), receivedAt: new Date() }, dto.note, session);
      await this.putIn(t, t.toBranchId, t.number, user, session);
      return t;
    });
  }

  /** The receiving branch does not take the goods: they are the sender's stock again. */
  reject(id: string, reason: string, user: AuthUser) {
    return this.conn.transaction(async session => {
      const cur = await this.load(id, user, session);
      if (cur.forItem) {
        if (!has(user, cur.fromBranchId)) throw new ForbiddenException('Only the branch that is said to have given the piece can reject');
        const t = await this.transition(id, ['PENDING'], 'REJECTED', user, {}, reason, session);
        await this.tellItem(t, 'REJECTED', session, reason);
        return t;
      }
      if (cur.status !== 'IN_TRANSIT') {                              // from before: nothing has left yet
        if (!has(user, cur.fromBranchId) && !has(user, cur.toBranchId)) throw new ForbiddenException('Only the two branches can reject');
        return this.transition(id, BEFORE, 'REJECTED', user, {}, reason, session);
      }
      if (!has(user, cur.toBranchId)) throw new ForbiddenException('Only the receiving branch can reject. Take the goods back instead.');
      const t = await this.transition(id, ['IN_TRANSIT'], 'REJECTED', user, {}, reason, session);
      await this.putIn(t, t.fromBranchId, `${t.number} rejected: ${reason}`, user, session, 'CAME_BACK');
      return t;
    });
  }

  /** The sender takes the goods back while the other branch has not answered yet. */
  cancel(id: string, reason: string, user: AuthUser) {
    return this.conn.transaction(async session => {
      const cur = await this.load(id, user, session);
      if (cur.forItem) {
        if (!has(user, cur.toBranchId)) throw new ForbiddenException('Only the branch that sold the piece can take this back');
        const t = await this.transition(id, ['PENDING'], 'CANCELLED', user, {}, reason, session);
        await this.tellItem(t, null, session);
        return t;
      }
      const sent = cur.status === 'IN_TRANSIT';
      if (!(has(user, cur.fromBranchId) || (!sent && String(cur.requestedBy) === user.id))) throw new ForbiddenException('Only the sending branch can take the goods back');
      const t = await this.transition(id, sent ? ['IN_TRANSIT'] : BEFORE, 'CANCELLED', user, {}, reason, session);
      if (sent) await this.putIn(t, t.fromBranchId, `${t.number} taken back: ${reason}`, user, session, 'CAME_BACK');
      return t;
    });
  }

  // ---------- a piece that was typed on a bill and came from another branch ----------
  /** The branch that sold it asks; nothing moves before the other branch confirms. Used by the source of an item (ItemSourceService). */
  async askForSold(i: { fromBranchId: string; toBranchId: string; productId: string; qty: number; forItem: NonNullable<Transfer['forItem']> }, user: AuthUser, session: ClientSession) {
    const items = await this.readItems(i.fromBranchId, [{ productId: i.productId, qty: i.qty }]), number = await this.numbering.next(i.fromBranchId, 'TR', session);
    const [t] = await this.model.create([{ number, fromBranchId: oid(i.fromBranchId), toBranchId: oid(i.toBranchId), items, forItem: i.forItem, status: 'PENDING', requestedBy: oid(user.id),
      history: [{ status: 'PENDING', at: new Date(), by: user.id }] }] as any[], { session });
    return t;
  }

  private async confirmSold(cur: any, dto: DispatchDto, user: AuthUser, session: ClientSession) {
    if (!has(user, cur.fromBranchId)) throw new ForbiddenException('Only the branch that is said to have given the piece can confirm');
    if (cur.status !== 'PENDING') throw new ConflictException('Transfer must be PENDING for this action');
    const f = cur.forItem, items = await this.withHuids(cur.items, cur.fromBranchId, dto.huids, session), now = new Date();
    const t = await this.transition(String(cur._id), ['PENDING'], 'RECEIVED', user, { items, approvedBy: oid(user.id), approvedAt: now, receivedAt: now }, dto.note, session);
    await this.takeOut(t, `${t.number}: sold at the other branch as ${f.sku}${f.invoiceNumber ? `, bill ${f.invoiceNumber}` : ''}`, user, session);
    for (const i of items) await this.huid.toSoldItem(i.huids ?? [], { ...f, branchId: t.toBranchId }, t.number, user.id, session);
    await this.tellItem(t, 'CONFIRMED', session);
    return t;
  }

  /** The source of the item is changed. A request that waits is withdrawn; a confirmed one gives the pieces back to their branch (admin only). */
  async withdrawSold(id: string, user: AuthUser, session: ClientSession) {
    const cur = await this.model.findById(id).session(session), was = cur?.status;
    if (!cur || (was !== 'PENDING' && was !== 'RECEIVED')) return;
    if (was === 'RECEIVED' && user.role !== 'ADMIN') throw new ForbiddenException(`The other branch has already confirmed ${cur.number}. Only the admin can change it now.`);
    const t = await this.transition(id, [was], 'CANCELLED', user, {}, 'The source of the item was changed', session);
    if (was === 'PENDING') return;
    for (const i of t.items as any[]) {
      await this.inventory.move({ productId: String(i.productId), branchId: String(t.fromBranchId), type: 'ADJUST', qty: i.qty, refType: 'TRANSFER', refId: String(t._id), note: `${t.number} undone: the piece came from somewhere else`, actorId: user.id }, session);
      await this.huid.backFromSoldItem(i.huids ?? [], i.productId, t.fromBranchId, t.number, user.id, session);
    }
  }

  /** Shows the answer of the other branch on the item itself. */
  private tellItem(t: any, state: 'CONFIRMED' | 'REJECTED' | null, session: ClientSession, note?: string) {
    return this.products.updateOne({ _id: t.forItem.productId, 'origin.transferId': t._id },
      state ? { $set: { 'origin.state': state, ...(note && { 'origin.note': note }) } } : { $unset: { origin: 1 } }, { session });
  }

  async list(q: TransferQueryDto, user: AuthUser) {
    const f: Record<string, any> = {}, mine = q.branchId ? oid(q.branchId) : user.role === 'ADMIN' ? undefined : { $in: user.branchIds.map(oid) };
    if (q.status) f.status = q.status;
    if (q.waiting) f.$or = [{ status: 'IN_TRANSIT', ...(mine && { toBranchId: mine }) }, { status: { $in: BEFORE }, ...(mine && { fromBranchId: mine }) }];   // whose turn it is
    else if (mine) f.$or = [{ fromBranchId: mine }, { toBranchId: mine }];
    const [items, total] = await Promise.all([
      this.model.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.model.countDocuments(f)]);
    return { items, total, page: q.page, limit: q.limit };
  }

  get(id: string, user: AuthUser) { return this.load(id, user); }

  /** Every open branch, by name only: an owner has to be able to choose a branch that is not his. */
  branchNames() { return this.branches.names(); }
}
