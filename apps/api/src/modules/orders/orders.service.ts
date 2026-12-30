import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser, OPEN_ORDER, ORDER_STATUSES, ORDER_STATUS_LABEL, OrderItem, OrderStatus, cleanMobile, hasPermission, orderItemProblem, orderMetalText, payModeLabel } from '@ajay/shared';
import { escapeRegex } from '../../common/dto/page-query.dto';
import { saveOnce } from '../../common/utils/once';
import { AccountsService } from '../accounts/accounts.service';
import { BranchesService } from '../branches/branches.service';
import { BulkService } from '../bulk/bulk.service';
import { CustomersService } from '../customers/customers.service';
import { KarigarService, istDay } from '../karigar/karigar.service';
import { NumberingService } from '../numbering/numbering.service';
import { AssignOrderDto, CancelOrderDto, CreateOrderDto, OrderAdvanceDto, OrderListQueryDto, OrderMoneyDto, ReadyOrderDto, ReworkOrderDto, UpdateOrderDto } from './dto/order.dto';
import { CustomOrder } from './order.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
const grams = (mg: number) => (mg / 1000).toFixed(3);
/** 2027-02-31 looks like a day but is none. */
const isDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) || 0).toISOString().slice(0, 10) === day;
const dayText = (day: string) => day.split('-').reverse().join('/');
type Order = CustomOrder & { _id: any };

/**
 * Custom orders: jewellery made for one customer.
 *  - Everything that is money or metal goes through the books that exist already, in the same transaction: the advance is the customer's
 *    advance (receipt, day book), the work is a karigar job (metal, labour), and the sale is a normal bill.
 *  - The finished piece never becomes stock of the shop: it waits here and is sold with its bill. Only when the order is cancelled
 *    after it was finished does it go into combined stock.
 *  - Taking an order and its bill: everyone who sells. Karigar and labour: karigar.manage. Cancelling: invoice.void.
 */
@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(CustomOrder.name) private orders: Model<CustomOrder>,
    @InjectConnection() private conn: Connection,
    private numbering: NumberingService, private branches: BranchesService, private customers: CustomersService,
    private accounts: AccountsService, private karigars: KarigarService, private bulk: BulkService,
  ) {}

  // ---------- small helpers ----------
  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }
  private assertKarigar(user: AuthUser) {
    if (!hasPermission(user.role, 'karigar.manage')) throw new ForbiddenException('Only the owner or admin can give work to a karigar and take it back');
  }
  private assertDay(day: string) {
    if (!isDay(day)) throw new BadRequestException('Choose the delivery date');
    if (day < istDay()) throw new BadRequestException('The delivery date is in the past');
  }
  private cleanItem(i: OrderItem): OrderItem {
    const problem = orderItemProblem(i);
    if (problem) throw new BadRequestException(problem);
    return { name: i.name.trim(), metal: i.metal, ...(i.metal === 'GOLD' ? { karat: i.karat } : { purityPct: i.purityPct }), pieces: i.pieces, ...(i.weightMg && { weightMg: i.weightMg }) };
  }
  private note(user: AuthUser, text: string) { return { at: new Date(), by: user.id, name: user.name, text }; }
  /** What the karigar is told on his job. */
  private work(o: Pick<CustomOrder, 'orderNo' | 'item'>) {
    return `${o.orderNo}: ${o.item.name}${o.item.pieces > 1 ? `, ${o.item.pieces} pieces` : ''}, ${orderMetalText(o.item)}${o.item.weightMg ? `, about ${grams(o.item.weightMg)} g` : ''}`.slice(0, 200);
  }

  /** The order, when this person may see it. */
  private async load(id: string, user: AuthUser, session?: ClientSession): Promise<Order> {
    const o = await this.orders.findById(id).session(session ?? null);
    if (!o || (user.role !== 'ADMIN' && !user.branchIds.includes(String(o.branchId)))) throw new NotFoundException('Order not found');
    return o as any;
  }
  private assertOpen(o: Order, ...allowed: OrderStatus[]) {
    if ((allowed.length ? allowed : OPEN_ORDER).includes(o.status)) return;
    throw new BadRequestException(o.status === 'BILLED' ? `${o.orderNo} is billed already (${o.invoiceNumber})` : `This cannot be done: ${o.orderNo} is “${ORDER_STATUS_LABEL[o.status].toLowerCase()}” now`);
  }
  /** Changes the order only if nobody else has moved it on in the meantime. */
  private async step(o: Order, set: Partial<CustomOrder>, text: string, user: AuthUser, session: ClientSession, more: { $unset?: object; $push?: object } = {}) {
    const upd = await this.orders.findOneAndUpdate({ _id: o._id, status: o.status }, { $set: set, ...(more.$unset && { $unset: more.$unset }), $push: { history: this.note(user, text), ...more.$push } } as any, { new: true, session });
    if (!upd) throw new ConflictException(`${o.orderNo} was changed by someone else at this moment. Open it again.`);
    return this.plain(upd, user);
  }
  /** What leaves the server: labour is only for those who deal with karigars. */
  private plain(o: any, user: AuthUser): any {
    const { done, ...x } = typeof o.toJSON === 'function' ? o.toJSON() : { ...o }, seen = done && { ...done };
    if (seen && !hasPermission(user.role, 'karigar.manage')) delete seen.labourPaise;
    return { ...x, ...(seen && { done: seen }), advancePaise: (x.advances ?? []).reduce((s: number, a: any) => s + a.amountPaise, 0) };
  }

  // ---------- taking the order ----------
  async create(dto: CreateOrderDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]);
    const customer = await this.customers.findOne(dto.customerId), item = this.cleanItem(dto.item as OrderItem);
    if (dto.karigarId) this.assertKarigar(user);
    return saveOnce(this.conn, 'custom-order', dto, async session => {
      this.assertDay(dto.deliveryDate);
      const orderNo = await this.numbering.next(dto.branchId, 'CO', session), _id = new Types.ObjectId();
      const head = { _id, orderNo, branchId: oid(dto.branchId), item }, first = dto.advance && (await this.takeMoney(head, dto.customerId, dto.advance, user, session));
      const work = dto.karigarId && (await this.karigars.openForOrder(head, { karigarId: dto.karigarId, description: this.work(head), dueDate: dto.deliveryDate }, user, session));
      const [o] = await this.orders.create([{ ...head, customerId: oid(dto.customerId), estimatePaise: dto.estimatePaise || undefined, deliveryDate: dto.deliveryDate, remark: dto.remark?.trim() || undefined, designs: dto.designs ?? [],
        status: work ? 'WITH_KARIGAR' : 'NEW', advances: first ? [first] : [], ...(work && { jobId: work.job._id, jobNo: work.job.jobNo, karigarId: oid(dto.karigarId), karigar: work.karigar }),
        history: [this.note(user, 'Order taken'), ...(work ? [this.note(user, `Given to ${work.karigar} (${work.job.jobNo})`)] : [])], createdBy: oid(user.id) } as any], { session });
      return { ...this.plain(o, user), customer: { _id: dto.customerId, name: customer.name, mobile: customer.mobile } };
    });
  }

  private async takeMoney(o: { orderNo: string; branchId: any }, customerId: any, m: OrderMoneyDto, user: AuthUser, session: ClientSession) {
    const r = await this.accounts.advanceIn(String(customerId), { branchId: String(o.branchId), amountPaise: m.amountPaise, mode: m.mode, ref: m.ref, note: `Order ${o.orderNo}` }, user, session);
    return { receiptNo: r.receiptNo, amountPaise: m.amountPaise, mode: m.mode, at: new Date() };
  }

  /** More advance for the same order. */
  addAdvance(id: string, dto: OrderAdvanceDto, user: AuthUser) {
    return saveOnce(this.conn, `order-advance:${id}`, dto, async session => {
      const o = await this.load(id, user, session); this.assertOpen(o);
      const paid = await this.takeMoney(o, o.customerId, dto, user, session);
      return { ...(await this.step(o, {}, `Advance received (${paid.receiptNo})`, user, session, { $push: { advances: paid } })), receiptNo: paid.receiptNo };
    });
  }

  /** The details can be corrected until the piece is finished; after that only the day and the remark. */
  async update(id: string, dto: UpdateOrderDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const o = await this.load(id, user, session); this.assertOpen(o);
      if (o.status === 'READY' && dto.item) throw new BadRequestException(`${o.orderNo} is ready. What was made is changed on the bill.`);
      if (dto.deliveryDate && dto.deliveryDate !== o.deliveryDate) this.assertDay(dto.deliveryDate);
      const set: Record<string, unknown> = {}, off: Record<string, 1> = {};
      const put = (k: string, v: unknown) => { if (v === undefined) return; if (v === null || v === '') off[k] = 1; else set[k] = v; };
      if (dto.item) set.item = this.cleanItem(dto.item as OrderItem);
      put('estimatePaise', dto.estimatePaise === 0 ? null : dto.estimatePaise); put('remark', dto.remark?.trim()); put('deliveryDate', dto.deliveryDate); put('designs', dto.designs);
      if (o.jobId && dto.item) await this.karigars.renameForOrder(o.jobId, this.work({ orderNo: o.orderNo, item: set.item as OrderItem }), session);
      return this.step(o, set as any, 'Details changed', user, session, Object.keys(off).length ? { $unset: off } : {});
    });
  }

  // ---------- the work ----------
  /** Gives the work to a karigar. To another one only while the first has nothing of ours. */
  assign(id: string, dto: AssignOrderDto, user: AuthUser) {
    this.assertKarigar(user);
    return saveOnce(this.conn, `order-assign:${id}`, dto, async session => {
      const o = await this.load(id, user, session); this.assertOpen(o, 'NEW', 'WITH_KARIGAR');
      if (dto.dueDate && !isDay(dto.dueDate)) throw new BadRequestException('Choose the day on which he brings it');
      if (String(o.karigarId) === dto.karigarId) throw new BadRequestException(`${o.karigar} has this order already`);
      if (o.jobId && !(await this.karigars.endForOrder(o.jobId, false, session)))
        throw new BadRequestException(`${o.karigar} still has metal or labour on ${o.jobNo}. Enter first what comes back (“Metal returned”), then give the order to another karigar.`);
      const w = await this.karigars.openForOrder(o, { karigarId: dto.karigarId, description: this.work(o), dueDate: dto.dueDate ?? o.deliveryDate }, user, session);
      return this.step(o, { status: 'WITH_KARIGAR', jobId: w.job._id, jobNo: w.job.jobNo, karigarId: oid(dto.karigarId), karigar: w.karigar }, `Given to ${w.karigar} (${w.job.jobNo})`, user, session);
    });
  }

  /** The finished piece is here. From a karigar: its weight leaves his account and his labour is written down. */
  ready(id: string, dto: ReadyOrderDto, user: AuthUser) {
    return saveOnce(this.conn, `order-ready:${id}`, dto, async session => {
      const o = await this.load(id, user, session); this.assertOpen(o, 'NEW', 'WITH_KARIGAR');
      const { item } = o, grossMg = dto.grossMg ?? dto.netMg, fromKarigar = o.status === 'WITH_KARIGAR';
      if (grossMg < dto.netMg) throw new BadRequestException('The gross weight cannot be less than the net weight');
      if (dto.netMg < item.pieces) throw new BadRequestException('The weight is too small for the number of pieces');
      if (fromKarigar) {
        this.assertKarigar(user);
        await this.karigars.receiveForOrder(o.jobId, { metal: item.metal, karat: item.karat, purityPct: item.purityPct, netMg: dto.netMg, labourPaise: dto.labourPaise, note: `Order ${o.orderNo}`, close: dto.closeJob }, user, session);
      } else if (dto.labourPaise) throw new BadRequestException('Labour can only be entered for an order that a karigar made');
      const done = { netMg: dto.netMg, grossMg, ...(dto.photo && { photo: dto.photo }), ...(dto.note?.trim() && { note: dto.note.trim() }), fromKarigar, ...(fromKarigar && { labourPaise: dto.labourPaise ?? 0 }), at: new Date() };
      return this.step(o, { status: 'READY', done }, `Ready, ${grams(dto.netMg)} g`, user, session);
    });
  }

  /** The finished piece has to be changed, or its weight was typed wrongly: "Ready" is taken back. */
  rework(id: string, dto: ReworkOrderDto, user: AuthUser) {
    return saveOnce(this.conn, `order-rework:${id}`, dto, async session => {
      const o = await this.load(id, user, session), why = dto.note?.trim() ? `: ${dto.note.trim()}` : ''; this.assertOpen(o, 'READY');
      if (!o.done!.fromKarigar) return this.step(o, { status: 'NEW' }, `Not ready after all${why}`, user, session, { $unset: { done: 1 } });
      this.assertKarigar(user);
      const { item } = o, j = await this.karigars.giveBackForOrder(o, o.jobId, { metal: item.metal, karat: item.karat, purityPct: item.purityPct, netMg: o.done!.netMg, labourPaise: o.done!.labourPaise, note: `Order ${o.orderNo} back to the karigar` }, user, session);
      return this.step(o, { status: 'WITH_KARIGAR', jobId: j._id, jobNo: j.jobNo }, `Back to ${o.karigar}${why}`, user, session, { $unset: { done: 1 } });
    });
  }

  /** The advance stays in the customer's account: for another purchase, or to be paid back there. */
  cancel(id: string, dto: CancelOrderDto, user: AuthUser) {
    return saveOnce(this.conn, `order-cancel:${id}`, dto, async session => {
      const o = await this.load(id, user, session); this.assertOpen(o);
      let more = '', lotNo: string | undefined;
      if (o.status === 'WITH_KARIGAR') more = (await this.karigars.endForOrder(o.jobId, true, session)) ? '' : `. ${o.jobNo} with ${o.karigar} stays open: enter there what comes back`;
      if (o.status === 'READY' && (dto.categoryId || o.done!.fromKarigar)) {
        if (!dto.categoryId) throw new BadRequestException('The piece is finished. Choose the category under which it goes into combined stock.');
        const lot = await this.bulk.createLot({ branchId: String(o.branchId), metal: o.item.metal, karat: o.item.karat as any, purityPct: o.item.purityPct, categoryId: dto.categoryId, pieces: o.item.pieces, netMg: o.done!.netMg, grossMg: o.done!.grossMg,
          description: `${o.item.name}, cancelled order ${o.orderNo}`.slice(0, 200) }, user, session, o.done!.fromKarigar ? { kind: 'KARIGAR', karigarId: String(o.karigarId), jobId: String(o.jobId) } : { kind: 'MANUAL' }, `Cancelled order ${o.orderNo}`);
        lotNo = lot.lotNo; more = `. The piece is in combined stock ${lotNo}`;
      }
      return this.step(o, { status: 'CANCELLED', cancelReason: dto.reason.trim(), ...(lotNo && { lotNo }) }, `Cancelled: ${dto.reason.trim()}${more}`, user, session);
    });
  }

  // ---------- the bill (used by the till) ----------
  /** The order a bill is made for: it must be ready, of this branch and this customer, and its piece must be on the bill (as the line with the order's own id). */
  async forBill(id: string, bill: { branchId: any; customerId?: any; lines: { productId: any; newItem?: unknown }[] }) {
    const o: Order | null = (await this.orders.findById(id).lean()) as any;
    if (!o || String(o.branchId) !== String(bill.branchId)) throw new NotFoundException('Order not found in this branch');
    this.assertOpen(o, 'READY');
    if (String(o.customerId) !== String(bill.customerId ?? '')) throw new BadRequestException(`${o.orderNo} is the order of another customer`);
    if (!bill.lines.some(l => String(l.productId) === String(o._id) && l.newItem)) throw new BadRequestException(`The item of ${o.orderNo} is not on the bill`);
    return o;
  }
  /** Inside the bill's transaction. Two bills for the same order cannot both get here. */
  async billed(id: any, bill: { id: any; number: string; branchId: any; customerId?: any; lines: any[] }, user: AuthUser, session: ClientSession) {
    const o = await this.forBill(String(id), bill);
    await this.step(o, { status: 'BILLED', invoiceId: oid(bill.id), invoiceNumber: bill.number }, `Bill ${bill.number}`, user, session);
    return o;
  }

  // ---------- views ----------
  private scope(user: AuthUser, branchId?: string): Record<string, any> {
    if (branchId) { this.assertBranch(user, branchId); return { branchId: oid(branchId) }; }
    return user.role === 'ADMIN' ? {} : { branchId: { $in: user.branchIds.map(oid) } };
  }

  async list(q: OrderListQueryDto, user: AuthUser) {
    const base: Record<string, any> = { ...this.scope(user, q.branchId), ...(q.customerId && { customerId: oid(q.customerId) }) }, open = q.status === 'OPEN' || OPEN_ORDER.includes(q.status as OrderStatus);
    const f: Record<string, any> = { ...base, ...(q.status && { status: q.status === 'OPEN' ? { $in: OPEN_ORDER } : q.status }) }, typed = q.q?.trim() ?? '', digits = cleanMobile(typed), text = /^\d{3,}$/.test(digits) ? digits : typed;       // a number may be pasted with +91
    if (text) { const rx = new RegExp(escapeRegex(text), 'i'); f.$or = [{ orderNo: rx }, { 'item.name': rx }, { customerId: { $in: await this.customers.idsMatching(text) } }]; }
    const today = istDay(), n = (x: object) => this.orders.countDocuments({ ...base, ...x });
    const [items, total, late, ...each] = await Promise.all([
      this.orders.find(f).sort((open ? { deliveryDate: 1, _id: 1 } : { _id: -1 }) as any).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.orders.countDocuments(f), n({ status: { $in: ['NEW', 'WITH_KARIGAR'] }, deliveryDate: { $lt: today } }), ...ORDER_STATUSES.map(status => n({ status }))]);
    const names = await this.customers.names(items.map((o: any) => o.customerId));
    return { items: items.map((o: any) => { const { history: _h, ...x } = this.plain(o, user); return { ...x, customer: { _id: String(o.customerId), ...names.get(String(o.customerId)) } }; }), total, page: q.page, limit: q.limit, today,
      counts: { late, ...Object.fromEntries(ORDER_STATUSES.map((s, i) => [s, each[i]])) } };
  }

  async get(id: string, user: AuthUser) {
    const o = await this.load(id, user), customer = await this.customers.findOne(String(o.customerId));
    const [balance, job] = await Promise.all([this.accounts.advanceOf(String(o.customerId)), o.jobId ? this.karigars.brief(o.jobId) : null]);
    return { ...this.plain(o, user), customer: { _id: customer._id, name: customer.name, mobile: customer.mobile, address: customer.address }, customerAdvancePaise: balance, job };
  }

  /** Open orders that have to be handed over until `days` from today, for the reminders. */
  async dueRows(branchIds: Types.ObjectId[] | undefined, today: string, days: number) {
    const until = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const rows: any[] = await this.orders.find({ status: { $in: OPEN_ORDER }, deliveryDate: { $lte: until }, ...(branchIds && { branchId: { $in: branchIds } }) }).sort({ deliveryDate: 1 }).limit(200).lean();
    return rows.map(o => ({ orderId: String(o._id), customerId: String(o.customerId), dueDate: o.deliveryDate as string,
      title: `Order ${o.orderNo}, ${o.item.name}: ${o.status === 'READY' ? 'ready, waiting for the customer' : o.status === 'WITH_KARIGAR' ? `with ${o.karigar}` : 'not given to a karigar yet'}` }));
  }

  // ---------- papers ----------
  private async paper(id: string, user: AuthUser) {
    const o = await this.load(id, user), b: any = await this.branches.findOne(String(o.branchId));
    const rows: [string, string][] = [['To be made', `${o.item.name}${o.item.pieces > 1 ? ` (${o.item.pieces} pieces)` : ''}`], ['Metal', orderMetalText(o.item)], ...(o.item.weightMg ? [['Estimated weight', `${grams(o.item.weightMg)} g`] as [string, string]] : [])];
    return { order: o, rows, photos: o.designs, branch: { name: b.name, address: b.address, gstin: b.gstin, receiptPaper: b.receiptPaper ?? 'A5' } };
  }

  /** For the customer: what was ordered, the estimate, the day, and the advance paid. */
  async slip(id: string, user: AuthUser, money: (paise: number) => string) {
    const { order: o, rows, ...p } = await this.paper(id, user), c = await this.customers.findOne(String(o.customerId)), paid = o.advances.reduce((s, a) => s + a.amountPaise, 0);
    if (o.status === 'CANCELLED') throw new BadRequestException(`${o.orderNo} is cancelled`);
    if (o.done) rows.push(['Weight of the finished piece', `${grams(o.done.netMg)} g`]);
    rows.push(['Delivery date', dayText(o.deliveryDate)]);
    if (o.estimatePaise) rows.push(['Estimated cost', money(o.estimatePaise)]);
    for (const a of o.advances) rows.push([`Advance ${a.receiptNo}`, `${money(a.amountPaise)}, ${payModeLabel(a.mode)}`]);
    if (o.estimatePaise && paid) rows.push(['Left to pay (estimate)', money(Math.max(0, o.estimatePaise - paid))]);
    if (o.remark) rows.push(['Remark', o.remark]);
    return { ...p, no: o.orderNo, customer: { name: c.name, mobile: c.mobile }, slip: { title: 'CUSTOM ORDER', receiptNo: o.orderNo, numberLabel: 'Order no', date: o.createdAt, rows, partyLabel: 'Customer',
      ...(paid && { amountPaise: paid, amountLabel: 'Advance received' }), note: 'Weight and cost are estimates. The bill is made with the real weight and the rate of that day.' } };
  }

  /** For the karigar: what to make and until when. No price and nothing about the customer. */
  async karigarSlip(id: string, user: AuthUser) {
    this.assertKarigar(user);
    const { order: o, rows, ...p } = await this.paper(id, user), job = o.jobId ? await this.karigars.brief(o.jobId) : null;
    if (!o.karigar) throw new BadRequestException('Give the order to a karigar first');
    rows.push(['To be brought by', dayText(job?.dueDate ?? o.deliveryDate)]);
    if (o.remark) rows.push(['Remark', o.remark]);
    return { ...p, no: o.jobNo!, customer: { name: o.karigar }, slip: { title: 'WORK FOR KARIGAR', receiptNo: o.jobNo!, numberLabel: 'Job no', date: new Date(), rows: [['Order no', o.orderNo] as [string, string], ...rows], partyLabel: 'Karigar' } };
  }
}
