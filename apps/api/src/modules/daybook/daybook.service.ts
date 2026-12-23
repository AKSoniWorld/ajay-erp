import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { saveOnce } from '../../common/utils/once';
import { CustomerLedger } from '../accounts/account.schema';
import { Customer } from '../customers/customer.schema';
import { DairyPayment } from '../dairy/dairy.schema';
import { GoldEntitlement } from '../gold/gold.schema';
import { NumberingService } from '../numbering/numbering.service';
import { Invoice } from '../pos/invoice.schema';
import { Report } from '../reports/report.types';
import { Supplier, SupplierLedger } from '../suppliers/supplier.schema';
import { BranchesService } from '../branches/branches.service';
import { CashClose, CashEntry, CashOpening } from './daybook.schema';
import { CloseDayDto, CreateCashEntryDto, SetOpeningDto } from './dto/daybook.dto';

const oid = (s: any) => new Types.ObjectId(String(s));
export const istDay = (d = new Date()) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
/** [start of that IST day, start of the next IST day) as real instants. */
export const dayStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
export const nextDay = (day: string) => new Date(dayStart(day).getTime() + 86_400_000);
const MODES = ['CASH', 'UPI', 'CARD', 'BANK'];                 // BANK = bank transfer or cheque

export interface DayBookEntry {
  at: Date; source: string; label: string; voucherNo?: string; party?: string; narration?: string;
  mode: 'CASH' | 'UPI' | 'CARD' | 'BANK'; direction: 'IN' | 'OUT'; amountPaise: number; branchId: string; refId?: string;
}
export interface SourceQuery { branchIds: Types.ObjectId[]; from: Date; to: Date }
type Reader = (q: SourceQuery) => Promise<DayBookEntry[]>;

/**
 * The day book is a read-only view over every place money moves — it never stores a second copy, so it cannot drift from the books:
 *  bills and refunds · customer advance / refund / due payments · dairy instalments · supplier payments · gold rate-locked advances ·
 *  shop expenses and other cash entries · and (registered by their own modules) loans and karigar labour.
 */
@Injectable()
export class DayBookService {
  private extra = new Map<string, Reader>();
  constructor(
    @InjectModel(Invoice.name) private invoices: Model<Invoice>,
    @InjectModel(CustomerLedger.name) private custLedger: Model<CustomerLedger>,
    @InjectModel(DairyPayment.name) private dairy: Model<DairyPayment>,
    @InjectModel(SupplierLedger.name) private supLedger: Model<SupplierLedger>,
    @InjectModel(Supplier.name) private suppliers: Model<Supplier>,
    @InjectModel(GoldEntitlement.name) private gold: Model<GoldEntitlement>,
    @InjectModel(Customer.name) private customers: Model<Customer>,
    @InjectModel(CashEntry.name) private cash: Model<CashEntry>,
    @InjectModel(CashOpening.name) private openings: Model<CashOpening>,
    @InjectModel(CashClose.name) private closes: Model<CashClose>,
    private numbering: NumberingService, private branches: BranchesService, @InjectConnection() private conn: Connection,
  ) {}

  /** Other modules (loans, karigar) add their own money movements here when they start. */
  register(name: string, reader: Reader) { this.extra.set(name, reader); }

  /** The branches a user may look at: their own; an admin may name any. */
  scope(user: AuthUser, branchId?: string): Types.ObjectId[] | undefined {
    if (branchId) { if (user.role !== 'ADMIN' && !user.branchIds.includes(branchId)) throw new ForbiddenException('Branch access denied'); return [oid(branchId)]; }
    return user.role === 'ADMIN' ? undefined : user.branchIds.map(oid);
  }

  async entries(branchIds: Types.ObjectId[] | undefined, from: Date, to: Date): Promise<DayBookEntry[]> {
    const ids = branchIds ?? (await this.branches.list({ role: 'ADMIN', id: '', name: '', branchIds: [] } as AuthUser)).map((b: any) => b._id as Types.ObjectId);
    const q: SourceQuery = { branchIds: ids, from, to }, win = { $gte: from, $lt: to };
    const rows: DayBookEntry[] = [];
    const add = (e: Omit<DayBookEntry, 'branchId'> & { branchId: any }) => { if (MODES.includes(e.mode) && e.amountPaise > 0) rows.push({ ...e, branchId: String(e.branchId) }); };

    // bills (money in) and credit notes (refunds, stored as negative payments)
    for (const i of await this.invoices.find({ branchId: { $in: ids }, status: 'FINAL', finalizedAt: win }).select('number type branchId customerId payments finalizedAt').lean())
      for (const p of i.payments ?? [])
        add({ at: i.finalizedAt!, source: i.type === 'SALE' ? 'SALE' : 'CREDIT_NOTE', label: i.type === 'SALE' ? 'Sale' : 'Credit note refund', voucherNo: i.number, party: String(i.customerId ?? ''), mode: p.mode,
          direction: p.amountPaise >= 0 ? 'IN' : 'OUT', amountPaise: Math.abs(p.amountPaise), branchId: i.branchId, refId: String(i._id) });
    // customer advance, advance refund, due payments
    for (const l of await this.custLedger.find({ branchId: { $in: ids }, kind: { $in: ['ADVANCE_RECEIPT', 'ADVANCE_REFUND', 'DUE_PAYMENT'] }, at: win }).lean())
      add({ at: l.at, source: l.kind, label: l.kind === 'ADVANCE_RECEIPT' ? 'Advance received' : l.kind === 'ADVANCE_REFUND' ? 'Advance refunded' : 'Due payment received', voucherNo: l.receiptNo, party: String(l.customerId),
        mode: l.mode as any, direction: l.kind === 'ADVANCE_REFUND' ? 'OUT' : 'IN', amountPaise: Math.abs(l.delta), branchId: l.branchId, refId: String(l._id) });
    // dairy instalments
    for (const p of await this.dairy.find({ branchId: { $in: ids }, at: win }).lean())
      add({ at: p.at, source: 'DAIRY', label: 'Dairy instalment', voucherNo: p.receiptNo, party: String(p.customerId), mode: p.mode, direction: 'IN', amountPaise: p.amountPaise, branchId: p.branchId, refId: String(p._id) });
    // supplier payments (cash paid, also when it settles fine metal; payments made in metal have no mode)
    for (const l of await this.supLedger.find({ branchId: { $in: ids }, kind: 'PAYMENT', at: win }).lean())
      add({ at: (l as any).at, source: 'SUPPLIER', label: 'Supplier payment', voucherNo: l.voucherNo, party: `S:${l.supplierId}`, narration: l.note, mode: l.mode as any, direction: 'OUT',
        amountPaise: l.account === 'CASH' ? Math.abs(l.delta) : l.cashPaise ?? 0, branchId: l.branchId, refId: String(l._id) });
    // gold rate-locked advance: money received, and handed back when reversed
    for (const g of await this.gold.find({ branchId: { $in: ids }, 'source.kind': 'PAYMENT', createdAt: win }).lean())
      add({ at: g.createdAt, source: 'GOLD_LOCK', label: 'Gold rate-locked advance', voucherNo: g.entitlementNo, party: String(g.customerId), mode: g.source.mode as any, direction: 'IN', amountPaise: g.amountPaise + (g.residuePaise ?? 0), branchId: g.branchId, refId: String(g._id) });
    for (const g of await this.gold.find({ branchId: { $in: ids }, 'source.kind': 'PAYMENT', status: 'REVERSED', reversedAt: win, refundMode: { $exists: true } }).lean() as any[])
      add({ at: g.reversedAt, source: 'GOLD_LOCK_REFUND', label: 'Gold lock refunded', voucherNo: g.entitlementNo, party: String(g.customerId), mode: g.refundMode, direction: 'OUT', amountPaise: g.amountPaise, branchId: g.branchId, refId: String(g._id) });
    // shop expenses and other cash entries (by their own day)
    const fromDay = istDay(from), toDay = istDay(new Date(to.getTime() - 1));
    for (const c of await this.cash.find({ branchId: { $in: ids }, status: 'ACTIVE', day: { $gte: fromDay, $lte: toDay } }).lean())
      add({ at: new Date(Math.max(dayStart(c.day).getTime(), Math.min(c.createdAt.getTime(), nextDay(c.day).getTime() - 1))), source: c.kind, label: c.kind === 'EXPENSE' ? `Expense${c.category ? ` — ${c.category}` : ''}` : c.kind === 'OTHER_IN' ? 'Cash in' : 'Cash out',
        voucherNo: c.voucherNo, narration: c.narration, mode: c.mode, direction: c.kind === 'OTHER_IN' ? 'IN' : 'OUT', amountPaise: c.amountPaise, branchId: c.branchId, refId: String(c._id) });
    for (const reader of this.extra.values()) for (const e of await reader(q)) add({ ...e, branchId: e.branchId });

    // names: customers (plain id) and suppliers ("S:id")
    const cust = new Set<string>(), sup = new Set<string>();
    for (const e of rows) if (e.party) (e.party.startsWith('S:') ? sup : cust).add(e.party.replace('S:', ''));
    const cn = new Map((await this.customers.find({ _id: { $in: [...cust].filter(Boolean).map(oid) } }).select('name').lean()).map(c => [String(c._id), c.name]));
    const sn = new Map((await this.suppliers.find({ _id: { $in: [...sup].map(oid) } }).select('name').lean()).map(s => [String(s._id), s.name]));
    for (const e of rows) if (e.party) e.party = e.party.startsWith('S:') ? sn.get(e.party.slice(2)) : cn.get(e.party) ?? undefined;
    return rows.sort((a, b) => +a.at - +b.at);
  }

  // ---------- day book report ----------
  async dayBook(user: AuthUser, q: { from?: string; to?: string; branchId?: string; mode?: string }): Promise<Report> {
    const today = istDay(), from = q.from ?? today, to = q.to ?? from;
    if (from > to) throw new BadRequestException('from must not be after to');
    const rows = (await this.entries(this.scope(user, q.branchId), dayStart(from), nextDay(to))).filter(e => !q.mode || e.mode === q.mode);
    const names = new Map((await this.branches.list(user)).map((b: any) => [String(b._id), b.name as string]));
    const inP = rows.filter(r => r.direction === 'IN').reduce((s, r) => s + r.amountPaise, 0), outP = rows.filter(r => r.direction === 'OUT').reduce((s, r) => s + r.amountPaise, 0);
    return { title: 'Day book', period: { from, to },
      columns: [{ key: 'time', label: 'Time', type: 'text' }, { key: 'branch', label: 'Branch', type: 'text' }, { key: 'voucherNo', label: 'Voucher / bill', type: 'text' }, { key: 'label', label: 'Particulars', type: 'text' },
        { key: 'party', label: 'Party', type: 'text' }, { key: 'mode', label: 'Mode', type: 'text' }, { key: 'inPaise', label: 'Money in', type: 'money' }, { key: 'outPaise', label: 'Money out', type: 'money' }],
      rows: rows.map(r => ({ time: new Date(r.at.getTime() + 19_800_000).toISOString().slice(0, 16).replace('T', ' '), branch: names.get(r.branchId) ?? '', voucherNo: r.voucherNo ?? '', label: r.label + (r.narration ? ` · ${r.narration}` : ''),
        party: r.party ?? '', mode: r.mode, inPaise: r.direction === 'IN' ? r.amountPaise : 0, outPaise: r.direction === 'OUT' ? r.amountPaise : 0 })),
      totals: { inPaise: inP, outPaise: outP, netPaise: inP - outP },
      meta: { note: 'Built from bills, customer and supplier receipts/payments, dairy, gold lock, loans, karigar and cash entries. Nothing is stored twice.' } };
  }

  // ---------- daily cash report ----------
  async openingFor(branchId: string, day: string) {
    const cfg = await this.openings.findOne({ branchId: oid(branchId) }).lean();
    if (cfg && day < cfg.date) throw new BadRequestException(`Cash opening was set from ${cfg.date}; choose a day on or after it`);
    const base = cfg?.date ?? '2000-01-01';
    const prior = (await this.entries([oid(branchId)], dayStart(base), dayStart(day))).filter(e => e.mode === 'CASH');
    const net = prior.reduce((s, e) => s + (e.direction === 'IN' ? e.amountPaise : -e.amountPaise), 0);
    return { openingPaise: (cfg?.amountPaise ?? 0) + net, openingSet: !!cfg, since: cfg?.date };
  }

  async cashReport(user: AuthUser, branchId: string, day: string) {
    this.scope(user, branchId);
    const branch = await this.branches.findOne(branchId);
    const { openingPaise, openingSet, since } = await this.openingFor(branchId, day);
    const today = await this.entries([oid(branchId)], dayStart(day), nextDay(day));
    const by = (mode: string, dir: 'IN' | 'OUT') => { const m = new Map<string, number>(); for (const e of today) if (e.mode === mode && e.direction === dir) m.set(e.label, (m.get(e.label) ?? 0) + e.amountPaise); return [...m].map(([label, amountPaise]) => ({ label, amountPaise })).sort((a, b) => b.amountPaise - a.amountPaise); };
    const tot = (mode: string, dir: 'IN' | 'OUT') => today.filter(e => e.mode === mode && e.direction === dir).reduce((s, e) => s + e.amountPaise, 0);
    const cashIn = tot('CASH', 'IN'), cashOut = tot('CASH', 'OUT'), expected = openingPaise + cashIn - cashOut;
    const close = await this.closes.findOne({ branchId: oid(branchId), day }).lean();
    return { branchId, branchName: branch.name, day, openingPaise, openingSet, openingSince: since,
      cash: { in: by('CASH', 'IN'), out: by('CASH', 'OUT'), inPaise: cashIn, outPaise: cashOut }, expectedClosingPaise: expected,
      digital: { upiInPaise: tot('UPI', 'IN'), upiOutPaise: tot('UPI', 'OUT'), cardInPaise: tot('CARD', 'IN'), cardOutPaise: tot('CARD', 'OUT'), bankInPaise: tot('BANK', 'IN'), bankOutPaise: tot('BANK', 'OUT') },
      // changedPaise: what the expected cash moved by after the day was closed (an admin's late entry, or a bill made offline that day and sent later)
      close: close ? { countedPaise: close.countedPaise, expectedPaise: close.expectedPaise, variancePaise: close.variancePaise, note: close.note, at: (close as any).updatedAt, changedPaise: expected - close.expectedPaise } : null };
  }

  cashReportAsReport(r: Awaited<ReturnType<DayBookService['cashReport']>>): Report {
    const rows: Record<string, any>[] = [{ label: 'Opening cash', receiptsPaise: r.openingPaise, paymentsPaise: 0 },
      ...r.cash.in.map(x => ({ label: `Received: ${x.label}`, receiptsPaise: x.amountPaise, paymentsPaise: 0 })), ...r.cash.out.map(x => ({ label: `Paid: ${x.label}`, receiptsPaise: 0, paymentsPaise: x.amountPaise })),
      { label: 'Expected closing cash', receiptsPaise: r.expectedClosingPaise, paymentsPaise: 0 }];
    if (r.close) rows.push({ label: 'Counted cash', receiptsPaise: r.close.countedPaise, paymentsPaise: 0 }, { label: 'Difference (counted − expected)', receiptsPaise: r.close.variancePaise, paymentsPaise: 0 },
      ...(r.close.changedPaise ? [{ label: 'Changed after the day was closed', receiptsPaise: r.close.changedPaise, paymentsPaise: 0 }] : []));
    rows.push({ label: 'UPI received / paid', receiptsPaise: r.digital.upiInPaise, paymentsPaise: r.digital.upiOutPaise }, { label: 'Card received / paid', receiptsPaise: r.digital.cardInPaise, paymentsPaise: r.digital.cardOutPaise },
      { label: 'Bank received / paid', receiptsPaise: r.digital.bankInPaise, paymentsPaise: r.digital.bankOutPaise });
    return { title: `Daily cash report — ${r.branchName}`, period: { from: r.day, to: r.day }, columns: [{ key: 'label', label: 'Particulars', type: 'text' }, { key: 'receiptsPaise', label: 'Amount in', type: 'money' }, { key: 'paymentsPaise', label: 'Amount out', type: 'money' }],
      rows, meta: { note: r.openingSet ? `Opening counted from ${r.openingSince}.` : 'No opening cash has been set: counted from the first entry (set it for an exact figure).' } };
  }

  async closeDay(dto: CloseDayDto, user: AuthUser) {
    this.scope(user, dto.branchId);
    const r = await this.cashReport(user, dto.branchId, dto.day);
    await this.closes.updateOne({ branchId: oid(dto.branchId), day: dto.day }, { $set: { expectedPaise: r.expectedClosingPaise, countedPaise: dto.countedPaise, variancePaise: dto.countedPaise - r.expectedClosingPaise, note: dto.note, closedBy: oid(user.id) } }, { upsert: true });
    return this.cashReport(user, dto.branchId, dto.day);
  }

  async setOpening(dto: SetOpeningDto, user: AuthUser) {
    this.scope(user, dto.branchId); await this.branches.findOne(dto.branchId);
    await this.openings.updateOne({ branchId: oid(dto.branchId) }, { $set: { date: dto.date, amountPaise: dto.amountPaise, setBy: oid(user.id) } }, { upsert: true });
    return this.openings.findOne({ branchId: oid(dto.branchId) }).lean();
  }
  getOpening(branchId: string, user: AuthUser) { this.scope(user, branchId); return this.openings.findOne({ branchId: oid(branchId) }).lean(); }

  // ---------- expenses / other cash entries ----------
  async createEntry(dto: CreateCashEntryDto, user: AuthUser) {
    this.scope(user, dto.branchId); await this.branches.findOne(dto.branchId);
    const day = dto.day ?? istDay();
    if (day > istDay()) throw new BadRequestException('Cannot enter a future date');
    return saveOnce(this.conn, 'cash-entry', dto, async session => {
      if (user.role !== 'ADMIN' && await this.closes.exists({ branchId: oid(dto.branchId), day }))
        throw new ForbiddenException(`${day} is already closed. Enter it for today, or ask an admin to add it.`);
      const voucherNo = await this.numbering.next(dto.branchId, 'EX', session);
      const [e] = await this.cash.create([{ voucherNo, branchId: oid(dto.branchId), day, kind: dto.kind, mode: dto.mode, amountPaise: dto.amountPaise, category: dto.category, narration: dto.narration, status: 'ACTIVE', createdBy: oid(user.id) }], { session });
      return e;
    });
  }
  async voidEntry(id: string, reason: string, user: AuthUser) {
    const e = await this.cash.findById(id);
    if (!e) throw new NotFoundException('Entry not found');
    this.scope(user, String(e.branchId));
    if (await this.closes.exists({ branchId: e.branchId, day: e.day }) && user.role !== 'ADMIN') throw new ForbiddenException('That day is already closed. Ask an admin to void the entry.');
    const upd = await this.cash.findOneAndUpdate({ _id: e._id, status: 'ACTIVE' }, { $set: { status: 'VOID', voidReason: reason, voidedBy: oid(user.id) } }, { new: true });
    if (!upd) throw new BadRequestException('Already void');
    return upd;
  }
  async listEntries(user: AuthUser, q: { branchId?: string; day?: string }) {
    const ids = this.scope(user, q.branchId);
    return this.cash.find({ ...(ids && { branchId: { $in: ids } }), ...(q.day && { day: q.day }) }).sort({ day: -1, createdAt: -1 }).limit(200).lean();
  }
}
