import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { formatINR } from '../../common/utils/money';
import { dairyStatusFromPaid } from '../../engines/dairy.engine';
import { CustomerAccount, CustomerLedger } from '../accounts/account.schema';
import { Customer } from '../customers/customer.schema';
import { DairyScheme } from '../dairy/dairy.schema';
import { KarigarService } from '../karigar/karigar.service';
import { LoansService } from '../loans/loans.service';
import { istDay, MessagingService } from '../messaging/messaging.service';
import { CreateReminderDto, SendReminderDto } from './dto/reminder.dto';
import { OrdersService } from '../orders/orders.service';
import { Reminder } from './reminder.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** An unpaid customer due is reminded about once it is this many days old. */
export const DUE_REMINDER_AFTER_DAYS = 15;

export type ReminderKind = 'BIRTHDAY' | 'ANNIVERSARY' | 'DAIRY_DUE' | 'DUE_PAYMENT' | 'LOAN_DUE' | 'KARIGAR_JOB' | 'ORDER' | 'CUSTOM';
export interface ReminderItem {
  key: string; kind: ReminderKind; title: string; dueDate: string; daysAway: number; customerId?: string; customerName?: string; mobile?: string; amountPaise?: number;
  ref?: { schemeId?: string; loanId?: string; jobId?: string; orderId?: string; reminderId?: string }; canMessage: boolean; overdue: boolean;
}

/**
 * "What needs my attention": everything is worked out from the live records, so a reminder disappears by itself when the
 * thing is dealt with (instalment paid, due settled, loan repaid, job closed). Only hand-written reminders are stored.
 */
@Injectable()
export class RemindersService {
  constructor(
    @InjectModel(Reminder.name) private model: Model<Reminder>,
    @InjectModel(Customer.name) private customers: Model<Customer>,
    @InjectModel(DairyScheme.name) private schemes: Model<DairyScheme>,
    @InjectModel(CustomerAccount.name) private accounts: Model<CustomerAccount>,
    @InjectModel(CustomerLedger.name) private ledger: Model<CustomerLedger>,
    private loans: LoansService, private karigars: KarigarService, private messaging: MessagingService, private orders: OrdersService,
  ) {}

  private scope(user: AuthUser, branchId?: string): Types.ObjectId[] | undefined {
    if (branchId) { if (user.role !== 'ADMIN' && !user.branchIds.includes(branchId)) throw new ForbiddenException('Branch access denied'); return [oid(branchId)]; }
    return user.role === 'ADMIN' ? undefined : user.branchIds.map(oid);
  }

  async list(user: AuthUser, q: { branchId?: string; days?: number }) {
    const today = istDay(), days = q.days ?? 7, ids = this.scope(user, q.branchId), items: ReminderItem[] = [];
    const away = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    const push = (i: Omit<ReminderItem, 'daysAway' | 'overdue'>) => items.push({ ...i, daysAway: away(i.dueDate), overdue: i.dueDate < today });

    // birthdays and anniversaries coming up (customers belong to the whole shop)
    for (let n = 0; n <= days; n++) {
      const day = addDays(today, n);
      for (const [field, kind, label] of [['dob', 'BIRTHDAY', 'Birthday'], ['anniversary', 'ANNIVERSARY', 'Anniversary']] as const)
        for (const c of await this.messaging.customersWithDateOn(field, day))
          push({ key: `${kind}:${c._id}:${day}`, kind, title: `${label}${n === 0 ? ' today' : ''}`, dueDate: day, customerId: String(c._id), canMessage: !c.smsOptOut });
    }
    // dairy: instalments missed
    const sf: Record<string, any> = ids ? { branchId: { $in: ids } } : {};
    for (const s of await this.schemes.find(sf).lean()) {
      const st = dairyStatusFromPaid({ start: s.startDate, monthly: s.monthlyPaise, durationMonths: s.durationMonths as 6 | 11 | 12, type: s.schemeType, bonusInstallments: s.bonusInstallments }, s.paidPaise);
      if (st.missed > 0 && st.status !== 'COMPLETED')
        push({ key: `DAIRY:${s._id}`, kind: 'DAIRY_DUE', title: `Scheme ${s.schemeNo}: ${st.missed} instalment${st.missed > 1 ? 's' : ''} missed`, dueDate: today, customerId: String(s.customerId), amountPaise: st.missed * s.monthlyPaise, ref: { schemeId: String(s._id) }, canMessage: true });
    }
    // customer dues that have been unpaid for a while (age = last time a due was created)
    const lf: Record<string, any> = { kind: 'DUE_CREATED' }; if (ids) lf.branchId = { $in: ids };
    const last = await this.ledger.aggregate([{ $match: lf }, { $group: { _id: '$customerId', at: { $max: '$at' } } }]);
    const lastBy = new Map(last.map(l => [String(l._id), l.at as Date]));
    for (const a of await this.accounts.find({ customerId: { $in: [...lastBy.keys()].map(oid) }, duePaise: { $gt: 0 } }).lean()) {
      const since = istDay(lastBy.get(String(a.customerId))!), age = -away(since);
      if (age >= DUE_REMINDER_AFTER_DAYS) push({ key: `DUE:${a.customerId}`, kind: 'DUE_PAYMENT', title: `Due of ${formatINR(a.duePaise)} unpaid for ${age} days`, dueDate: addDays(since, DUE_REMINDER_AFTER_DAYS), customerId: String(a.customerId), amountPaise: a.duePaise, canMessage: true });
    }
    // loans past maturity or maturing soon
    for (const l of await this.loans.dueRows(ids, today, days))
      push({ key: `LOAN:${l.loanId}`, kind: 'LOAN_DUE', title: `Loan ${l.loanNo} ${l.overdue ? 'is past its due date' : 'falls due'} — owed ${formatINR(l.totalToClosePaise)}`, dueDate: l.maturityDate, customerId: l.customerId, amountPaise: l.totalToClosePaise, ref: { loanId: l.loanId }, canMessage: true });
    // karigar jobs past due
    for (const j of await this.karigars.overdueJobs(ids, today)) push({ key: `JOB:${j.jobId}`, kind: 'KARIGAR_JOB', title: `Job ${j.jobNo} with ${j.karigar} is overdue — ${j.description}`, dueDate: j.dueDate, ref: { jobId: j.jobId }, canMessage: false });
    // custom orders to be handed over
    for (const o of await this.orders.dueRows(ids, today, days)) push({ key: `ORDER:${o.orderId}`, kind: 'ORDER', title: o.title, dueDate: o.dueDate, customerId: o.customerId, ref: { orderId: o.orderId }, canMessage: false });
    // hand-written reminders
    const cf: Record<string, any> = { status: 'OPEN', dueDate: { $lte: addDays(today, days) } };
    if (ids) cf.$or = [{ branchId: { $in: ids } }, { branchId: { $exists: false } }];
    for (const r of await this.model.find(cf).sort({ dueDate: 1 }).limit(200).lean())
      push({ key: `CUSTOM:${r._id}`, kind: 'CUSTOM', title: r.title + (r.note ? ` — ${r.note}` : ''), dueDate: r.dueDate, customerId: r.customerId ? String(r.customerId) : undefined, ref: { reminderId: String(r._id) }, canMessage: !!r.customerId });

    const cs = await this.customers.find({ _id: { $in: [...new Set(items.map(i => i.customerId).filter(Boolean) as string[])].map(oid) } }).select('name mobile').lean();
    const by = new Map(cs.map(c => [String(c._id), c]));
    for (const i of items) if (i.customerId) { const c = by.get(i.customerId); i.customerName = c?.name; i.mobile = c?.mobile; }
    items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.kind.localeCompare(b.kind));
    return { today, days, items };
  }

  async create(dto: CreateReminderDto, user: AuthUser) {
    if (dto.branchId) this.scope(user, dto.branchId);
    return this.model.create({ title: dto.title, note: dto.note, dueDate: dto.dueDate, customerId: dto.customerId && oid(dto.customerId), branchId: dto.branchId && oid(dto.branchId), status: 'OPEN', createdBy: oid(user.id) });
  }
  async done(id: string, user: AuthUser) {
    const r = await this.model.findOneAndUpdate({ _id: oid(id), status: 'OPEN' }, { $set: { status: 'DONE', doneAt: new Date(), doneBy: oid(user.id) } }, { new: true });
    if (!r) throw new NotFoundException('Reminder not found or already done');
    return r;
  }

  /** SMS for one reminder. The text and figures come from the live record (never from the browser), and one reminder is sent at most once a day. */
  async send(dto: SendReminderDto, user: AuthUser) {
    const today = istDay(), ids = this.scope(user), inScope = (b: any) => !ids || ids.some(i => String(i) === String(b));
    const cust = await this.customers.findById(dto.customerId).lean();
    if (!cust) throw new NotFoundException('Customer not found');
    const base = { customerId: dto.customerId, createdBy: user.id };
    let m;
    if (dto.kind === 'BIRTHDAY' || dto.kind === 'ANNIVERSARY') {
      if (!(dto.kind === 'BIRTHDAY' ? cust.dob : cust.anniversary)) throw new BadRequestException('No date is recorded for this customer');
      m = await this.messaging.enqueue({ ...base, kind: dto.kind, dedupeKey: `${dto.kind}:${dto.customerId}:${today.slice(0, 4)}` });
    } else if (dto.kind === 'DAIRY_DUE') {
      const s = dto.schemeId ? await this.schemes.findById(dto.schemeId).lean() : null;
      if (!s || String(s.customerId) !== dto.customerId || !inScope(s.branchId)) throw new NotFoundException('Scheme not found');
      const st = dairyStatusFromPaid({ start: s.startDate, monthly: s.monthlyPaise, durationMonths: s.durationMonths as 6 | 11 | 12, type: s.schemeType, bonusInstallments: s.bonusInstallments }, s.paidPaise);
      if (st.missed < 1) throw new BadRequestException('No instalment is pending on this scheme');
      m = await this.messaging.enqueue({ ...base, branchId: String(s.branchId), kind: 'DAIRY_DUE', vars: { schemeNo: s.schemeNo, months: st.missed, amount: formatINR(st.missed * s.monthlyPaise) }, dedupeKey: `DAIRY_DUE:${s._id}:${today}` });
    } else if (dto.kind === 'DUE_PAYMENT') {
      const a = await this.accounts.findOne({ customerId: oid(dto.customerId) }).lean();
      if (!a || a.duePaise < 1) throw new BadRequestException('This customer has no due');
      m = await this.messaging.enqueue({ ...base, kind: 'DUE_PAYMENT', vars: { amount: formatINR(a.duePaise) }, dedupeKey: `DUE_PAYMENT:${dto.customerId}:${today}` });
    } else {
      const l = dto.loanId ? (await this.loans.dueRows(ids, today, 3650)).find(x => x.loanId === dto.loanId && x.customerId === dto.customerId) : undefined;
      if (!l) throw new NotFoundException('Loan not found');
      m = await this.messaging.enqueue({ ...base, branchId: l.branchId, kind: 'LOAN_DUE', vars: { loanNo: l.loanNo, amount: formatINR(l.totalToClosePaise) }, dedupeKey: `LOAN_DUE:${l.loanId}:${today}` });
    }
    await this.messaging.dispatch(5);
    return this.messaging.list({ page: 1, limit: 1, customerId: dto.customerId } as any).then(r => r.items[0] ?? m);
  }
}
