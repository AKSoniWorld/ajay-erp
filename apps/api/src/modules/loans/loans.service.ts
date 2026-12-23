import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { AuthUser, addMonths, interestFor, loanPlan, monthlyInterest, payModeLabel, ratePctText } from '@ajay/shared';
import { env } from '../../config';
import { formatINR } from '../../common/utils/money';
import { saveOnce } from '../../common/utils/once';
import { BranchesService } from '../branches/branches.service';
import { lotPurity } from '../bulk/bulk.service';
import { CustomersService } from '../customers/customers.service';
import { DayBookService } from '../daybook/daybook.service';
import { NumberingService } from '../numbering/numbering.service';
import { CreateLoanDto, LoanListQueryDto, PayLoanDto } from './dto/loan.dto';
import { Loan, LoanTxn } from './loan.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
export const istDay = (d = new Date()) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
export { addMonths, interestFor };
export interface LoanState { outstandingPaise: number; ratePctPerMonth: number; accruedUpTo: string; interestDuePaise: number }
/** What is owed on `asOf`: interest already posted + interest accrued since. */
export const owedOn = (l: LoanState, asOf: string) => {
  const pending = interestFor(l.outstandingPaise, l.ratePctPerMonth, l.accruedUpTo, asOf);
  return { pendingInterestPaise: pending, interestDuePaise: l.interestDuePaise + pending, outstandingPaise: l.outstandingPaise, totalToClosePaise: l.outstandingPaise + l.interestDuePaise + pending };
};

const grams = (mg: number) => (mg / 1000).toFixed(3);
/** 2026-12-23 → 23/12/2026, as on the other documents. */
const dayText = (day: string) => day.split('-').reverse().join('/');

@Injectable()
export class LoansService implements OnModuleInit {
  constructor(
    @InjectModel(Loan.name) private loans: Model<Loan>,
    @InjectModel(LoanTxn.name) private txns: Model<LoanTxn>,
    @InjectConnection() private conn: Connection,
    private numbering: NumberingService, private branches: BranchesService, private customers: CustomersService, private dayBook: DayBookService,
  ) {}

  /** Loan money out (disbursed) and in (interest and principal) is part of the day book and cash report. */
  onModuleInit() {
    this.dayBook.register('loans', async q => (await this.txns.find({ branchId: { $in: q.branchIds }, kind: { $in: ['DISBURSE', 'INTEREST', 'PRINCIPAL'] }, at: { $gte: q.from, $lt: q.to } }).lean())
      .map(t => ({ at: t.at, source: 'LOAN', label: t.kind === 'DISBURSE' ? 'Loan given' : t.kind === 'INTEREST' ? 'Loan interest received' : 'Loan principal received', voucherNo: t.voucherNo ?? t.loanNo, party: t.customerId ? String(t.customerId) : undefined,
        narration: t.loanNo, mode: t.mode!, direction: (t.kind === 'DISBURSE' ? 'OUT' : 'IN') as 'IN' | 'OUT', amountPaise: t.amountPaise, branchId: String(t.branchId), refId: String(t._id) })));
  }

  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new ForbiddenException('Branch access denied');
  }

  async create(dto: CreateLoanDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId); await this.branches.assertAllExist([dto.branchId]); await this.customers.findOne(dto.customerId);
    const total = dto.items.reduce((s, i) => s + i.valuePaise, 0), maxLoan = Math.floor((total * env.LOAN_MAX_LTV_PCT) / 100);
    if (dto.principalPaise > maxLoan) throw new BadRequestException(`A loan can be at most ${env.LOAN_MAX_LTV_PCT}% of the pledged value: ${formatINR(maxLoan)} against ${formatINR(total)}`);
    if (dto.mode === 'CASH' && dto.principalPaise >= env.LOAN_CASH_LIMIT_PAISE && !dto.acknowledgeCashLimit)
      throw new BadRequestException({ code: 'CASH_LIMIT', message: `A cash loan of ${formatINR(env.LOAN_CASH_LIMIT_PAISE)} or more needs confirmation (the law restricts large cash lending). Pay by bank/UPI, or confirm to continue.` });
    for (const i of dto.items) if (i.netMg > i.grossMg) throw new BadRequestException(`${i.description}: net weight cannot exceed gross weight`);
    const start = dto.startDate ?? istDay(); if (start > istDay()) throw new BadRequestException('Start date cannot be in the future');
    const items = dto.items.map(i => ({ description: i.description, metal: i.metal, karat: i.metal === 'GOLD' ? i.karat : undefined, purityPct: lotPurity(i as any), grossMg: i.grossMg, netMg: i.netMg, valuePaise: i.valuePaise, ...(i.photos?.length && { photos: i.photos }) }));
    return saveOnce(this.conn, 'loan', dto, async session => {
      const loanNo = await this.numbering.next(dto.branchId, 'LN', session), voucherNo = await this.numbering.next(dto.branchId, 'LR', session);
      const [loan] = await this.loans.create([{ loanNo, branchId: oid(dto.branchId), customerId: oid(dto.customerId), principalPaise: dto.principalPaise, outstandingPaise: dto.principalPaise, ratePctPerMonth: dto.ratePctPerMonth,
        startDate: start, maturityDate: addMonths(start, dto.tenureMonths ?? 12), accruedUpTo: start, interestDuePaise: 0, items, totalValuePaise: total, status: 'ACTIVE', note: dto.note, createdBy: oid(user.id) }], { session });
      await this.txns.create([{ loanId: loan._id, loanNo, branchId: loan.branchId, customerId: loan.customerId, kind: 'DISBURSE', amountPaise: dto.principalPaise, mode: dto.mode, voucherNo, asOf: start,
        principalAfterPaise: dto.principalPaise, interestDueAfterPaise: 0, createdBy: oid(user.id) }], { session });
      return loan;
    });
  }

  private async load(id: string, user: AuthUser) {
    const l = await this.loans.findById(id);
    if (!l) throw new NotFoundException('Loan not found');
    this.assertBranch(user, l.branchId);
    return l;
  }

  /** What is owed today (or on a chosen date) — no writes. */
  async quote(id: string, user: AuthUser, asOf?: string) {
    const l = await this.load(id, user), day = asOf ?? istDay();
    if (day < l.accruedUpTo) throw new BadRequestException(`Interest is already posted up to ${l.accruedUpTo}`);
    return { loanNo: l.loanNo, asOf: day, status: l.status, maturityDate: l.maturityDate, overdue: l.status !== 'CLOSED' && day > l.maturityDate, ...owedOn(l, day) };
  }

  /** Repay: interest first accrues up to the date, then the payment is split into interest and principal. */
  async pay(id: string, dto: PayLoanDto, user: AuthUser) {
    if (dto.interestPaise + dto.principalPaise < 1) throw new BadRequestException('Enter an amount to pay');
    return saveOnce(this.conn, `loan-payment:${id}`, dto, async session => {
      const l = await this.loans.findById(id).session(session);
      if (!l) throw new NotFoundException('Loan not found');
      this.assertBranch(user, l.branchId);
      if (l.status === 'CLOSED') throw new BadRequestException(`${l.loanNo} is already closed`);
      const asOf = dto.asOf ?? istDay();
      if (asOf > istDay()) throw new BadRequestException('Date cannot be in the future');
      if (asOf < l.accruedUpTo) throw new BadRequestException(`Interest is already posted up to ${l.accruedUpTo}; use that date or later`);
      const owed = owedOn(l, asOf);
      if (dto.interestPaise > owed.interestDuePaise) throw new BadRequestException(`Interest due on ${asOf} is ${formatINR(owed.interestDuePaise)}`);
      if (dto.principalPaise > l.outstandingPaise) throw new BadRequestException(`Principal outstanding is ${formatINR(l.outstandingPaise)}`);
      const principalAfter = l.outstandingPaise - dto.principalPaise, dueAfter = owed.interestDuePaise - dto.interestPaise;
      // optimistic guard: only if nobody posted anything since we read it
      const upd = await this.loans.findOneAndUpdate({ _id: l._id, status: { $ne: 'CLOSED' }, accruedUpTo: l.accruedUpTo, outstandingPaise: l.outstandingPaise, interestDuePaise: l.interestDuePaise },
        { $set: { accruedUpTo: asOf, interestDuePaise: dueAfter, outstandingPaise: principalAfter }, $inc: { interestPaidPaise: dto.interestPaise, principalPaidPaise: dto.principalPaise } }, { new: true, session });
      if (!upd) throw new ConflictException('The loan changed while you were saving. Please try again.');
      const voucherNo = await this.numbering.next(String(l.branchId), 'LR', session);
      const base = { loanId: l._id, loanNo: l.loanNo, branchId: l.branchId, customerId: l.customerId, mode: dto.mode, voucherNo, asOf, principalAfterPaise: principalAfter, interestDueAfterPaise: dueAfter, note: dto.note, createdBy: oid(user.id) };
      if (dto.interestPaise) await this.txns.create([{ ...base, kind: 'INTEREST', amountPaise: dto.interestPaise }], { session });
      if (dto.principalPaise) await this.txns.create([{ ...base, kind: 'PRINCIPAL', amountPaise: dto.principalPaise }], { session });
      return { ...upd.toJSON(), payment: { voucherNo, asOf, interestPaise: dto.interestPaise, principalPaise: dto.principalPaise, principalAfterPaise: principalAfter, interestDueAfterPaise: dueAfter } };   // the till prints its slip
    });
  }

  /** Give the pledged items back. Only when nothing is owed (interest included) as of today. */
  release(id: string, user: AuthUser) {
    return this.conn.transaction(async session => {
      const l = await this.loans.findById(id).session(session);
      if (!l) throw new NotFoundException('Loan not found');
      this.assertBranch(user, l.branchId);
      if (l.status === 'CLOSED') throw new BadRequestException(`${l.loanNo} is already closed`);
      const today = istDay(), owed = owedOn(l, today);
      if (owed.totalToClosePaise > 0) throw new BadRequestException(`${formatINR(owed.totalToClosePaise)} is still owed (principal ${formatINR(owed.outstandingPaise)} + interest ${formatINR(owed.interestDuePaise)}). Collect it first.`);
      const upd = await this.loans.findOneAndUpdate({ _id: l._id, status: { $ne: 'CLOSED' }, outstandingPaise: 0, interestDuePaise: 0 }, { $set: { status: 'CLOSED', closedAt: new Date(), accruedUpTo: today } }, { new: true, session });
      if (!upd) throw new ConflictException('The loan changed while you were saving. Please try again.');
      await this.txns.create([{ loanId: l._id, loanNo: l.loanNo, branchId: l.branchId, customerId: l.customerId, kind: 'RELEASE', amountPaise: 0, asOf: today, principalAfterPaise: 0, interestDueAfterPaise: 0, note: 'Pledged items released', createdBy: oid(user.id) }], { session });
      return upd;
    });
  }

  /** Admin: the customer did not repay; the loan is marked defaulted (items stay held). */
  async markDefault(id: string, reason: string, user: AuthUser) {
    const l = await this.load(id, user);
    const upd = await this.loans.findOneAndUpdate({ _id: l._id, status: 'ACTIVE' }, { $set: { status: 'DEFAULTED', defaultReason: reason } }, { new: true });
    if (!upd) throw new BadRequestException('Only an active loan can be marked defaulted');
    await this.txns.create([{ loanId: l._id, loanNo: l.loanNo, branchId: l.branchId, customerId: l.customerId, kind: 'DEFAULT', note: reason, createdBy: oid(user.id) }]);
    return upd;
  }

  async list(q: LoanListQueryDto, user: AuthUser) {
    const f: Record<string, any> = {};
    if (q.branchId) { this.assertBranch(user, q.branchId); f.branchId = oid(q.branchId); } else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.customerId) f.customerId = oid(q.customerId);
    if (q.status) f.status = q.status;
    if (q.overdue) { f.status = { $ne: 'CLOSED' }; f.maturityDate = { $lt: istDay() }; }
    const [items, total] = await Promise.all([this.loans.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.loans.countDocuments(f)]);
    const who = await this.customers.names(items.map(l => l.customerId)), today = istDay();
    return { items: items.map(l => ({ ...l, customer: who.get(String(l.customerId)) ?? null, ...owedOn(l, today < l.accruedUpTo ? l.accruedUpTo : today), overdue: l.status !== 'CLOSED' && today > l.maturityDate })), total, page: q.page, limit: q.limit };
  }

  async get(id: string, user: AuthUser) {
    const l = await this.load(id, user), obj = l.toJSON() as any, today = istDay();
    const [txns, who] = await Promise.all([this.txns.find({ loanId: l._id }).sort({ at: 1, _id: 1 }).lean(), this.customers.names([l.customerId])]);
    return { ...obj, customer: who.get(String(l.customerId)) ?? null, txns, ...owedOn(l, today < l.accruedUpTo ? l.accruedUpTo : today), overdue: l.status !== 'CLOSED' && today > l.maturityDate };
  }

  /** Reminder rows: loans past maturity, or with interest unpaid for 30+ days. */
  async dueRows(branchIds: Types.ObjectId[] | undefined, today: string, withinDays: number) {
    const f: Record<string, any> = { status: { $ne: 'CLOSED' }, maturityDate: { $lte: new Date(Date.parse(`${today}T00:00:00Z`) + withinDays * 86_400_000).toISOString().slice(0, 10) } };
    if (branchIds) f.branchId = { $in: branchIds };
    const ls = await this.loans.find(f).sort({ maturityDate: 1 }).limit(200).lean();
    return ls.map(l => ({ loanId: String(l._id), loanNo: l.loanNo, customerId: String(l.customerId), branchId: String(l.branchId), maturityDate: l.maturityDate, overdue: today > l.maturityDate, ...owedOn(l, today < l.accruedUpTo ? l.accruedUpTo : today) }));
  }

  private async parties(l: any) {
    const [c, b] = await Promise.all([this.customers.findOne(String(l.customerId)), this.branches.findOne(String(l.branchId))]);
    return { customer: { name: c.name, mobile: c.mobile }, branch: { name: b.name, address: b.address, gstin: b.gstin, receiptPaper: (b as any).receiptPaper ?? 'A5' } };
  }

  /** The pledge slip: what was pledged (with its photos), the amount lent, and what it costs per month and until the due date. */
  async pledgeSlip(id: string, user: AuthUser, money: (paise: number) => string) {
    const l = await this.load(id, user), plan = loanPlan(l.principalPaise, l.ratePctPerMonth, l.startDate, l.maturityDate);
    const rows: [string, string][] = [['Date', dayText(l.startDate)], ['Due date', dayText(l.maturityDate)], ['Rate of interest', `${ratePctText(l.ratePctPerMonth)} per month (simple)`], ['Interest per month (30 days)', money(plan.monthlyPaise)],
      [`Interest until the due date (${plan.days} days)`, money(plan.interestPaise)], ['Total to pay on the due date', money(plan.totalPaise)], ['Pledged value', money(l.totalValuePaise)],
      ...l.items.map((i, n): [string, string] => [`Item ${n + 1}`, `${i.description} — ${i.metal === 'GOLD' ? `${i.karat ?? ''}K gold` : 'silver'}, gross ${grams(i.grossMg)} g, net ${grams(i.netMg)} g, value ${money(i.valuePaise)}`])];
    return { ...(await this.parties(l)), loan: l, photos: l.items.flatMap(i => i.photos ?? []), slip: { title: 'LOAN AGAINST ORNAMENTS', receiptNo: l.loanNo, date: l.createdAt, rows, amountPaise: l.principalPaise, amountLabel: 'Loan amount given', partyLabel: 'Pledged by',
      note: 'Interest is charged per day on the loan amount that is still open. Paying a part of the loan lowers the interest from that day.' } };
  }

  /** The slip for one collection: interest and loan amount received under one receipt number, and what is still open after it. */
  async paymentSlip(id: string, voucherNo: string, user: AuthUser, money: (paise: number) => string) {
    const l = await this.load(id, user), txns = await this.txns.find({ loanId: l._id, voucherNo, kind: { $in: ['INTEREST', 'PRINCIPAL'] } }).lean();
    if (!txns.length) throw new NotFoundException('No payment with this receipt number on this loan');
    const got = (kind: string) => txns.filter(t => t.kind === kind).reduce((s, t) => s + t.amountPaise, 0), interest = got('INTEREST'), principal = got('PRINCIPAL'), t = txns[0], open = t.principalAfterPaise ?? 0, due = t.interestDueAfterPaise ?? 0;
    const rows: [string, string][] = [['Loan no', l.loanNo], ['Loan amount', `${money(l.principalPaise)} on ${dayText(l.startDate)}`], ['Pledged items', l.items.map(i => i.description).join(', ')], ['Interest calculated up to', dayText(t.asOf ?? l.startDate)],
      ...(interest ? [['Interest received', money(interest)] as [string, string]] : []), ...(principal ? [['Loan amount received', money(principal)] as [string, string]] : []), ['Paid by', payModeLabel(t.mode!)],
      ['Loan amount still open', money(open)], ['Interest still due', money(due)], ...(open > 0 ? [['Interest per month from now', money(monthlyInterest(open, l.ratePctPerMonth))] as [string, string], ['Due date', dayText(l.maturityDate)] as [string, string]] : [])];
    return { ...(await this.parties(l)), slip: { title: 'LOAN PAYMENT RECEIPT', receiptNo: voucherNo, date: t.at, rows, amountPaise: interest + principal, ...(open + due === 0 && { note: 'This loan is fully paid.' }) } };
  }
}
