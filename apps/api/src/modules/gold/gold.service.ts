import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { formatINR } from '../../common/utils/money';
import { financialYearCode } from '../../engines/numbering';
import { AccountsService } from '../accounts/accounts.service';
import { BranchesService } from '../branches/branches.service';
import { Counter } from '../catalog/counter.schema';
import { CustomersService } from '../customers/customers.service';
import { DairyService } from '../dairy/dairy.service';
import { RatesService } from '../rates/rates.service';
import { User } from '../users/user.schema';
import { AdjustGoldDto, DairyConversionDto, GoldListQueryDto, GoldPreviewDto, GoldUseDto, LockedAdvanceDto, ReverseGoldDto } from './dto/gold.dto';
import { GoldEntitlement, GoldLedger } from './gold.schema';

const oid = (s: any) => new Types.ObjectId(String(s));
/** Whole milligrams the money buys at the rate. Rounded DOWN: the customer is never credited gold that was not paid for. */
export const mgFor = (amountPaise: number, ratePerGramPaise: number) => Math.floor((amountPaise * 1000) / ratePerGramPaise);
/** Money value of a weight at a rate (rounded to the paisa). */
export const valueFor = (mg: number, ratePerGramPaise: number) => Math.round((mg * ratePerGramPaise) / 1000);
const grams = (mg: number) => (mg / 1000).toFixed(3);

export interface GoldUseResolved { entitlementId: string; entitlementNo: string; karat: number; goldMg: number; lockedRatePaise: number; invoiceRatePaise: number; valuePaise: number }
type Rates = Record<string, { ratePerGramPaise: number }>;

/**
 * Gold entitlement = a fixed weight of gold (22K or 18K) that a customer holds at a rate locked on the day.
 * Two ways to get one — they stay two separate transaction types:
 *   DAIRY_CONVERSION  money already in a dairy scheme  → gold (rate cut)
 *   LOCKED_ADVANCE    advance money today              → gold at today's rate
 * Both end in the same lot + immutable ledger, and the lot is redeemed against a jewellery invoice (see redeem).
 * Money moves only through the existing Dairy / Accounts services, so no balance is ever duplicated.
 */
@Injectable()
export class GoldService {
  constructor(
    @InjectModel(GoldEntitlement.name) private lots: Model<GoldEntitlement>,
    @InjectModel(GoldLedger.name) private ledger: Model<GoldLedger>,
    @InjectModel(Counter.name) private counters: Model<any>,
    @InjectModel(User.name) private users: Model<User>,
    @InjectConnection() private conn: Connection,
    private rates: RatesService, private branches: BranchesService, private customers: CustomersService,
    private dairy: DairyService, private accounts: AccountsService,
  ) {}

  // ---------- helpers ----------
  private assertBranch(user: AuthUser, branchId: any) {
    if (user.role !== 'ADMIN' && !user.branchIds.includes(String(branchId))) throw new NotFoundException('Not found');
  }
  private async nextNo(branchId: any, kind: 'GC' | 'GL', session?: ClientSession) {
    const branch = await this.branches.findOne(String(branchId));
    const fy = financialYearCode();
    const c = await this.counters.findOneAndUpdate({ _id: `${kind}:${branchId}:${fy}` }, { $inc: { seq: 1 } }, { new: true, upsert: true, session });
    return `${branch.invoicePrefix}-${kind}-${fy}-${String(c.seq).padStart(6, '0')}`;
  }
  /** The selling rate this branch uses today for the purity (its own override, else head office). */
  private async lockedRate(branchId: any, karat: 22 | 18, session?: ClientSession) {
    const r = await this.rates.latest('GOLD', 'SALE', karat, session, undefined, String(branchId));
    if (!r) throw new BadRequestException(`No ${karat}K selling rate is set yet`);
    return { id: String(r._id), ratePerGramPaise: r.ratePerGramPaise, source: r.source as 'GLOBAL' | 'BRANCH', at: r.at };
  }
  private assertRateNotMoved(expected: number, rate: { ratePerGramPaise: number }, karat: number) {
    if (expected !== rate.ratePerGramPaise)
      throw new ConflictException({ code: 'RATE_CHANGED', message: `The ${karat}K rate changed to ${formatINR(rate.ratePerGramPaise)}/g while you were working. Check the new figures and confirm again.`, ratePerGramPaise: rate.ratePerGramPaise });
  }
  private view(l: any) { const o = l.toJSON ? l.toJSON() : l; return { ...o, remainingGrams: o.remainingMg / 1000, goldGrams: o.goldMg / 1000 }; }
  private async existing(requestId?: string) { return requestId ? this.lots.findOne({ requestId }) : null; }

  // ---------- preview (no writes) ----------
  async preview(dto: GoldPreviewDto, user: AuthUser) {
    let branchId: any = dto.branchId, amount = dto.amountPaise, available: number | undefined, forfeitsBonus = false, scheme: any;
    if (dto.schemeId) {
      scheme = await this.dairy.forGold(dto.schemeId);
      this.assertBranch(user, scheme.branchId);
      branchId = scheme.branchId; available = scheme.balancePaise; forfeitsBonus = scheme.forfeitsBonus;
      const want: number = amount ?? scheme.balancePaise; amount = want;
      if (want > scheme.balancePaise) throw new BadRequestException('Amount exceeds the scheme balance');
    } else {
      if (!branchId) throw new BadRequestException('branchId is required');
      this.assertBranch(user, branchId);
      if (!amount) throw new BadRequestException('amountPaise is required');
    }
    const rate = await this.lockedRate(branchId, dto.karat);
    const amt = amount!;
    const goldMg = mgFor(amt, rate.ratePerGramPaise), convertedPaise = valueFor(goldMg, rate.ratePerGramPaise);
    return { branchId: String(branchId), karat: dto.karat, ratePerGramPaise: rate.ratePerGramPaise, rateSource: rate.source, rateAt: rate.at,
      amountPaise: amt, goldMg, convertedPaise, leftOverPaise: amt - convertedPaise, availablePaise: available, forfeitsBonus,
      schemeNo: scheme?.schemeNo };
  }

  // ---------- 1. dairy rate cut ----------
  async convertDairy(dto: DairyConversionDto, user: AuthUser) {
    const seen = await this.existing(dto.requestId); if (seen) return this.view(seen);
    try {
      return await this.conn.transaction(async session => {
        const s = await this.dairy.forGold(dto.schemeId, session);
        this.assertBranch(user, s.branchId);
        const amount = dto.amountPaise ?? s.balancePaise;
        if (amount < 1) throw new BadRequestException('This scheme has no balance to convert');
        if (amount > s.balancePaise) throw new BadRequestException('Amount exceeds the scheme balance');
        const rate = await this.lockedRate(s.branchId, dto.karat, session);
        this.assertRateNotMoved(dto.expectedRatePaise, rate, dto.karat);
        const goldMg = mgFor(amount, rate.ratePerGramPaise);
        if (goldMg < 1) throw new BadRequestException('The amount is too small to buy 1 mg of gold');
        const converted = valueFor(goldMg, rate.ratePerGramPaise);      // the leftover (< 1 mg of money) simply stays in the scheme
        const entitlementNo = await this.nextNo(s.branchId, 'GC', session);
        const d = await this.dairy.convertToGold({ schemeId: dto.schemeId, amountPaise: converted, confirmForfeitBonus: dto.confirmForfeitBonus,
          entitlementNo, goldMg, karat: dto.karat, actorId: user.id }, session);
        return this.issue({ entitlementNo, type: 'DAIRY_CONVERSION', customerId: s.customerId, branchId: s.branchId, karat: dto.karat, rate, amountPaise: converted, goldMg,
          residuePaise: 0, source: { kind: 'DAIRY', schemeId: String(s._id), schemeNo: s.schemeNo, forfeitedBonus: d.forfeitedBonus }, note: dto.note, requestId: dto.requestId,
          dairyLedgerId: d.ledgerId }, user, session);
      });
    } catch (e: any) { if (e?.code === 11000 && dto.requestId) { const x = await this.existing(dto.requestId); if (x) return this.view(x); } throw e; }
  }

  // ---------- 2. gold rate-locked advance ----------
  async lockAdvance(dto: LockedAdvanceDto, user: AuthUser) {
    this.assertBranch(user, dto.branchId);
    await this.branches.assertAllExist([dto.branchId]);
    await this.customers.findOne(dto.customerId);
    if (dto.from === 'PAYMENT' && !dto.mode) throw new BadRequestException('Payment mode is required');
    const seen = await this.existing(dto.requestId); if (seen) return this.view(seen);
    try {
      return await this.conn.transaction(async session => {
        const rate = await this.lockedRate(dto.branchId, dto.karat, session);
        this.assertRateNotMoved(dto.expectedRatePaise, rate, dto.karat);
        const goldMg = mgFor(dto.amountPaise, rate.ratePerGramPaise);
        if (goldMg < 1) throw new BadRequestException('The amount is too small to buy 1 mg of gold');
        const converted = valueFor(goldMg, rate.ratePerGramPaise), residue = dto.amountPaise - converted;
        const entitlementNo = await this.nextNo(dto.branchId, 'GL', session);
        const ref = { entitlementNo, branchId: dto.branchId, userId: user.id };
        if (dto.from === 'ADVANCE_BALANCE') await this.accounts.advanceToGold(dto.customerId, converted, ref, session);   // guarded: cannot exceed the advance held
        else if (residue > 0) await this.accounts.advanceFromGold(dto.customerId, residue, { ...ref, note: `Part of payment too small to buy gold (${entitlementNo})` }, session);
        return this.issue({ entitlementNo, type: 'LOCKED_ADVANCE', customerId: oid(dto.customerId), branchId: oid(dto.branchId), karat: dto.karat, rate, amountPaise: converted, goldMg,
          residuePaise: dto.from === 'PAYMENT' ? residue : 0,
          source: dto.from === 'PAYMENT' ? { kind: 'PAYMENT', mode: dto.mode, ref: dto.ref } : { kind: 'ADVANCE_BALANCE' }, note: dto.note, requestId: dto.requestId }, user, session);
      });
    } catch (e: any) { if (e?.code === 11000 && dto.requestId) { const x = await this.existing(dto.requestId); if (x) return this.view(x); } throw e; }
  }

  /** Creates the lot and its first (CREDIT) ledger line. */
  private async issue(i: { entitlementNo: string; type: 'DAIRY_CONVERSION' | 'LOCKED_ADVANCE'; customerId: any; branchId: any; karat: 22 | 18;
    rate: { id: string; ratePerGramPaise: number; source: 'GLOBAL' | 'BRANCH' }; amountPaise: number; goldMg: number; residuePaise: number;
    source: GoldEntitlement['source']; note?: string; requestId?: string; dairyLedgerId?: Types.ObjectId }, user: AuthUser, session: ClientSession) {
    const [lot] = await this.lots.create([{ entitlementNo: i.entitlementNo, type: i.type, customerId: i.customerId, branchId: i.branchId, karat: i.karat,
      ratePerGramPaise: i.rate.ratePerGramPaise, rateId: i.rate.id, rateSource: i.rate.source, amountPaise: i.amountPaise, goldMg: i.goldMg, residuePaise: i.residuePaise,
      redeemedMg: 0, remainingMg: i.goldMg, status: 'ACTIVE', source: i.source, note: i.note, requestId: i.requestId, createdBy: oid(user.id) }], { session });
    await this.ledger.create([{ entitlementId: lot._id, entitlementNo: i.entitlementNo, customerId: i.customerId, branchId: i.branchId, karat: i.karat, direction: 'CREDIT',
      kind: i.type, goldMg: i.goldMg, balanceAfterMg: i.goldMg, lockedRatePaise: i.rate.ratePerGramPaise, valuePaise: i.amountPaise,
      dairyLedgerId: i.dairyLedgerId, note: i.note, createdBy: oid(user.id) }], { session });
    return this.view(lot);
  }

  // ---------- 3. use on a jewellery invoice ----------
  /**
   * Draft-time check (no writes). Gold is valued at the rate the BILL uses for that purity (today's/branch rate or the typed rate),
   * so the customer keeps the benefit of the locked weight. It can only offset gold of the same purity that is actually on the bill.
   * `lines` are the priced bill lines; `rates` the rates the bill uses (GOLD_22K, GOLD_18K, …).
   */
  async checkUse(inputs: GoldUseDto[], customerId: string | undefined, rates: Rates, lines: { metal: string; karat?: number; netMg: number; qty: number }[], session?: ClientSession) {
    if (!inputs.length) return { total: 0, items: [] as GoldUseResolved[] };
    if (!customerId) throw new BadRequestException('Select the customer before using gold entitlement');
    const ids = inputs.map(i => i.entitlementId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each gold entitlement can be used once per bill');
    const items: GoldUseResolved[] = [], perKarat = new Map<number, number>();
    for (const i of inputs) {
      const lot = await this.lots.findById(i.entitlementId).session(session ?? null);
      if (!lot || String(lot.customerId) !== customerId) throw new BadRequestException('Gold entitlement not found for this customer');
      if (lot.status !== 'ACTIVE') throw new BadRequestException(`Gold entitlement ${lot.entitlementNo} is not available`);
      if (i.goldMg > lot.remainingMg) throw new BadRequestException(`Only ${grams(lot.remainingMg)} g is left in ${lot.entitlementNo}`);
      const rate = rates[`GOLD_${lot.karat}K`]?.ratePerGramPaise;
      if (!rate) throw new BadRequestException(`No ${lot.karat}K rate is available for this bill`);
      perKarat.set(lot.karat, (perKarat.get(lot.karat) ?? 0) + i.goldMg);
      items.push({ entitlementId: String(lot._id), entitlementNo: lot.entitlementNo, karat: lot.karat, goldMg: i.goldMg, lockedRatePaise: lot.ratePerGramPaise,
        invoiceRatePaise: rate, valuePaise: valueFor(i.goldMg, rate) });
    }
    for (const [karat, mg] of perKarat) {
      const onBill = lines.filter(l => l.metal === 'GOLD' && l.karat === karat).reduce((s, l) => s + l.netMg * l.qty, 0);
      if (mg > onBill) throw new BadRequestException(`${grams(mg)} g of ${karat}K gold entitlement is more than the ${grams(onBill)} g of ${karat}K gold on this bill`);
    }
    return { total: items.reduce((s, x) => s + x.valuePaise, 0), items };
  }

  /** Inside the invoice-finalize transaction: guarded debit of the lot + ledger line linked to the invoice. Over-redemption is impossible. */
  async redeem(i: { entitlementId: string; goldMg: number; customerId: string; branchId: string; invoiceId: string; invoiceNumber: string; invoiceRatePaise: number; valuePaise: number; actorId: string },
    session: ClientSession) {
    const upd = await this.lots.findOneAndUpdate({ _id: oid(i.entitlementId), customerId: oid(i.customerId), status: 'ACTIVE', remainingMg: { $gte: i.goldMg } },
      { $inc: { remainingMg: -i.goldMg, redeemedMg: i.goldMg } }, { new: true, session });
    if (!upd) throw new BadRequestException('Gold entitlement was already used or is no longer available');
    if (upd.remainingMg === 0) await this.lots.updateOne({ _id: upd._id }, { $set: { status: 'EXHAUSTED' } }, { session });
    const [e] = await this.ledger.create([{ entitlementId: upd._id, entitlementNo: upd.entitlementNo, customerId: upd.customerId, branchId: oid(i.branchId), karat: upd.karat,
      direction: 'DEBIT', kind: 'INVOICE', goldMg: i.goldMg, balanceAfterMg: upd.remainingMg, lockedRatePaise: upd.ratePerGramPaise, valuePaise: valueFor(i.goldMg, upd.ratePerGramPaise),
      invoiceRatePaise: i.invoiceRatePaise, invoiceValuePaise: i.valuePaise, invoiceId: oid(i.invoiceId), invoiceNumber: i.invoiceNumber, createdBy: oid(i.actorId) }], { session });
    return e._id as Types.ObjectId;
  }

  // ---------- admin: reverse an unused lot / correct a lot ----------
  reverse(id: string, dto: ReverseGoldDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const lot = await this.lots.findById(id).session(session);
      if (!lot) throw new NotFoundException('Gold entitlement not found');
      if (lot.source.kind === 'PAYMENT' && !dto.refundMode) throw new BadRequestException('Say how the money was handed back (refund mode)');
      const upd = await this.lots.findOneAndUpdate({ _id: lot._id, status: 'ACTIVE', redeemedMg: 0 },
        { $set: { status: 'REVERSED', remainingMg: 0, reversedAt: new Date(), reversedBy: oid(user.id), reverseReason: dto.reason, ...(dto.refundMode && lot.source.kind === 'PAYMENT' && { refundMode: dto.refundMode }) } }, { new: true, session });
      if (!upd) throw new BadRequestException('Only an unused entitlement can be reversed. If part of it was used, make an adjustment instead.');
      const ref = { entitlementNo: lot.entitlementNo, branchId: String(lot.branchId), userId: user.id };
      if (lot.source.kind === 'DAIRY')
        await this.dairy.reverseGoldConversion({ schemeId: lot.source.schemeId!, amountPaise: lot.amountPaise, restoreBonus: !!lot.source.forfeitedBonus, entitlementNo: lot.entitlementNo, actorId: user.id }, session);
      else if (lot.source.kind === 'ADVANCE_BALANCE')
        await this.accounts.advanceFromGold(String(lot.customerId), lot.amountPaise, { ...ref, note: `Gold lock ${lot.entitlementNo} reversed` }, session);
      await this.ledger.create([{ entitlementId: lot._id, entitlementNo: lot.entitlementNo, customerId: lot.customerId, branchId: lot.branchId, karat: lot.karat, direction: 'DEBIT',
        kind: 'REVERSAL', goldMg: lot.goldMg, balanceAfterMg: 0, lockedRatePaise: lot.ratePerGramPaise, valuePaise: lot.amountPaise,
        note: `${dto.reason}${lot.source.kind === 'PAYMENT' ? ` — ${formatINR(lot.amountPaise)} refunded by ${dto.refundMode}` : ''}`, createdBy: oid(user.id) }], { session });
      return this.view(upd);
    });
  }

  adjust(id: string, dto: AdjustGoldDto, user: AuthUser) {
    return this.conn.transaction(async session => {
      const lot = await this.lots.findById(id).session(session);
      if (!lot) throw new NotFoundException('Gold entitlement not found');
      const credit = dto.type === 'CREDIT';
      // credit only gives back gold that was used (e.g. an invoice returned); it can never create gold that was not paid for
      const upd = await this.lots.findOneAndUpdate(
        credit ? { _id: lot._id, status: { $ne: 'REVERSED' }, redeemedMg: { $gte: dto.goldMg } } : { _id: lot._id, status: 'ACTIVE', remainingMg: { $gte: dto.goldMg } },
        { $inc: { remainingMg: credit ? dto.goldMg : -dto.goldMg, redeemedMg: credit ? -dto.goldMg : dto.goldMg } }, { new: true, session });
      if (!upd) throw new BadRequestException(credit ? 'Can only give back gold that was used from this entitlement' : 'Adjustment exceeds the gold left in this entitlement');
      await this.lots.updateOne({ _id: upd._id }, { $set: { status: upd.remainingMg === 0 ? 'EXHAUSTED' : 'ACTIVE' } }, { session });
      await this.ledger.create([{ entitlementId: upd._id, entitlementNo: upd.entitlementNo, customerId: upd.customerId, branchId: upd.branchId, karat: upd.karat, direction: dto.type,
        kind: 'MANUAL', goldMg: dto.goldMg, balanceAfterMg: upd.remainingMg, lockedRatePaise: upd.ratePerGramPaise, valuePaise: valueFor(dto.goldMg, upd.ratePerGramPaise),
        note: dto.reason, createdBy: oid(user.id) }], { session });
      return this.view({ ...upd.toJSON(), status: upd.remainingMg === 0 ? 'EXHAUSTED' : 'ACTIVE' });
    });
  }

  // ---------- views ----------
  /** Customer's gold at a glance: totals per purity + the lots that still have gold (each with its own locked rate). */
  async forCustomer(customerId: string) {
    const cid = oid(customerId);
    const [byKarat, active] = await Promise.all([
      this.lots.aggregate([{ $match: { customerId: cid, status: { $ne: 'REVERSED' } } },
        { $group: { _id: '$karat', issuedMg: { $sum: '$goldMg' }, redeemedMg: { $sum: '$redeemedMg' }, remainingMg: { $sum: '$remainingMg' }, lots: { $sum: 1 } } }, { $sort: { _id: -1 } }]),
      this.lots.find({ customerId: cid, status: 'ACTIVE' }).sort({ createdAt: 1 }).lean(),
    ]);
    const bn = await this.branchNames(active.map(l => l.branchId));
    return { customerId, byKarat: byKarat.map(g => ({ karat: g._id, issuedMg: g.issuedMg, redeemedMg: g.redeemedMg, remainingMg: g.remainingMg, lots: g.lots })),
      lots: active.map(l => ({ ...l, branchName: bn.get(String(l.branchId)) })) };
  }

  private async branchNames(ids: any[]) {
    const m = new Map<string, string>();
    for (const id of [...new Set(ids.filter(Boolean).map(String))]) { try { m.set(id, (await this.branches.findOne(id)).name); } catch { /* removed branch */ } }
    return m;
  }
  private async userNames(ids: any[]) {
    const u = [...new Set(ids.filter(Boolean).map(String))];
    const rows = u.length ? await this.users.find({ _id: { $in: u.map(oid) } }).select('name').lean() : [];
    return new Map(rows.map(r => [String(r._id), r.name]));
  }

  /** Full gold statement of a customer (newest first): date, type, amount, purity, locked rate, grams in/out, balance, invoice, branch, user. */
  async statement(customerId: string, page: number, limit: number) {
    const f = { customerId: oid(customerId) };
    const [items, total] = await Promise.all([this.ledger.find(f).sort({ at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(), this.ledger.countDocuments(f)]);
    const [bn, un] = await Promise.all([this.branchNames(items.map(e => e.branchId)), this.userNames(items.map(e => e.createdBy))]);
    return { items: items.map(e => ({ ...e, branchName: bn.get(String(e.branchId)), userName: un.get(String(e.createdBy)) })), total, page, limit };
  }

  private scope(q: { branchId?: string }, user: AuthUser) {
    if (q.branchId) { this.assertBranch(user, q.branchId); return { branchId: oid(q.branchId) }; }
    return user.role === 'ADMIN' ? {} : { branchId: { $in: user.branchIds.map(oid) } };
  }

  async list(q: GoldListQueryDto, user: AuthUser) {
    const f: Record<string, any> = { ...this.scope(q, user) };
    if (q.customerId) f.customerId = oid(q.customerId);
    if (q.type) f.type = q.type;
    if (q.status) f.status = q.status;
    const [items, total] = await Promise.all([this.lots.find(f).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(), this.lots.countDocuments(f)]);
    const who = await this.customers.names(items.map(l => l.customerId));
    return { items: items.map(l => ({ ...l, customer: who.get(String(l.customerId)) ?? null })), total, page: q.page, limit: q.limit };
  }

  /** Branch-wise records: gold issued / used / still owed, per branch and purity. */
  async summary(q: { branchId?: string }, user: AuthUser) {
    const rows = await this.lots.aggregate([{ $match: { ...this.scope(q, user), status: { $ne: 'REVERSED' } } },
      { $group: { _id: { branchId: '$branchId', karat: '$karat' }, lots: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' }, issuedMg: { $sum: '$goldMg' },
        redeemedMg: { $sum: '$redeemedMg' }, remainingMg: { $sum: '$remainingMg' } } }, { $sort: { '_id.branchId': 1, '_id.karat': -1 } }]);
    const bn = await this.branchNames(rows.map(r => r._id.branchId));
    return rows.map(r => ({ branchId: r._id.branchId, branchName: bn.get(String(r._id.branchId)), karat: r._id.karat, lots: r.lots, amountPaise: r.amountPaise,
      issuedMg: r.issuedMg, redeemedMg: r.redeemedMg, remainingMg: r.remainingMg }));
  }

  async get(id: string, user: AuthUser) {
    const lot = await this.lots.findById(id).lean();
    if (!lot) throw new NotFoundException('Gold entitlement not found');
    this.assertBranch(user, lot.branchId);
    const [entries, customer] = await Promise.all([this.ledger.find({ entitlementId: lot._id }).sort({ at: 1, _id: 1 }).lean(), this.customers.names([lot.customerId])]);
    const [bn, un] = await Promise.all([this.branchNames([lot.branchId, ...entries.map(e => e.branchId)]), this.userNames([lot.createdBy, ...entries.map(e => e.createdBy)])]);
    return { ...lot, branchName: bn.get(String(lot.branchId)), createdByName: un.get(String(lot.createdBy)), customer: customer.get(String(lot.customerId)) ?? null,
      ledger: entries.map(e => ({ ...e, branchName: bn.get(String(e.branchId)), userName: un.get(String(e.createdBy)) })) };
  }

  /** Customer-safe receipt data for a conversion / locked advance. */
  async receipt(id: string, user: AuthUser) {
    const lot = await this.lots.findById(id).lean();
    if (!lot) throw new NotFoundException('Gold entitlement not found');
    this.assertBranch(user, lot.branchId);
    const [customer, branch] = await Promise.all([this.customers.findOne(String(lot.customerId)), this.branches.findOne(String(lot.branchId))]);
    return { receiptNo: lot.entitlementNo, type: lot.type, date: lot.createdAt, karat: lot.karat, ratePerGramPaise: lot.ratePerGramPaise, amountPaise: lot.amountPaise,
      residuePaise: lot.residuePaise, goldMg: lot.goldMg, source: lot.source, mode: lot.source.mode,
      branch: { name: branch.name, address: branch.address, gstin: branch.gstin, receiptPaper: branch.receiptPaper ?? 'A5' }, customer: { name: customer.name, mobile: customer.mobile } };
  }
}
