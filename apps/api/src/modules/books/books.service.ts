import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { istRange } from '../../common/utils/time';
import { CustomerAccount } from '../accounts/account.schema';
import { DayBookService, istDay } from '../daybook/daybook.service';
import { RawStock } from '../exchange/raw.schema';
import { GoldEntitlement } from '../gold/gold.schema';
import { KarigarStock } from '../karigar/karigar.schema';
import { MetalAccount } from '../metal/metal.schema';
import { Invoice } from '../pos/invoice.schema';
import { GRAN_NAME, Gran, maxDaysFor } from '../reports/periods';
import { Report } from '../reports/report.types';
import { Purchase, Supplier } from '../suppliers/supplier.schema';
import { buildCashBook, buildGstSummary, buildHsnSummary, buildIncomeStatement, buildPosition } from './books-calc';
import { BooksQueryDto } from './dto/books.dto';

const oid = (s: any) => new Types.ObjectId(String(s));
const MAX_DOCS = 20_000;
void GRAN_NAME;

/** Accounting statements built from the records the shop already keeps. Nothing is stored twice. */
@Injectable()
export class BooksService {
  constructor(
    @InjectModel(Invoice.name) private invoices: Model<Invoice>, @InjectModel(Purchase.name) private purchases: Model<Purchase>,
    @InjectModel(CustomerAccount.name) private custAccounts: Model<CustomerAccount>, @InjectModel(Supplier.name) private suppliers: Model<Supplier>,
    @InjectModel(GoldEntitlement.name) private goldLots: Model<GoldEntitlement>, @InjectModel(MetalAccount.name) private metalAccounts: Model<MetalAccount>,
    @InjectModel(KarigarStock.name) private karigarStock: Model<KarigarStock>, @InjectModel(RawStock.name) private rawStock: Model<RawStock>,
    private dayBook: DayBookService,
  ) {}

  private range(q: BooksQueryDto, gran?: Gran) {
    const r = istRange(q.from, q.to);
    if (!r.valid || r.from >= r.to) throw new BadRequestException('Invalid date range');
    const max = maxDaysFor(gran);
    if (r.to.getTime() - r.from.getTime() > max * 86_400_000) throw new BadRequestException(`Date range is limited to ${max} days for this report`);
    return r;
  }
  private branchFilter(q: BooksQueryDto, u: AuthUser) {
    const ids = this.dayBook.scope(u, q.branchId);   // throws when the branch is not the user's
    return ids ? { branchId: { $in: ids } } : {};
  }
  private async load(q: BooksQueryDto, u: AuthUser, gran?: Gran) {
    const r = this.range(q, gran), bf = this.branchFilter(q, u);
    const [inv, pur] = await Promise.all([
      this.invoices.find({ ...bf, status: 'FINAL', finalizedAt: { $gte: r.from, $lt: r.to } }).select('type taxMode totals lines finalizedAt').limit(MAX_DOCS + 1).lean(),
      this.purchases.find({ ...bf, status: 'ACTIVE', billDate: { $gte: r.from, $lt: r.to } }).select('billDate subtotalPaise gstPaise totalPaise').limit(MAX_DOCS + 1).lean()]);
    if (inv.length > MAX_DOCS || pur.length > MAX_DOCS) throw new BadRequestException('Too many records for one report — narrow the dates or pick a branch');
    return { r, inv: inv as any[], pur: pur as any[] };
  }

  async gstSummary(q: BooksQueryDto, u: AuthUser): Promise<Report> {
    const gran = q.granularity ?? 'month', { r, inv, pur } = await this.load(q, u, gran);
    return buildGstSummary(inv, pur, { gran, from: r.fromStr, to: r.toStr });
  }
  async hsnSummary(q: BooksQueryDto, u: AuthUser): Promise<Report> { const { r, inv } = await this.load(q, u); return buildHsnSummary(inv, { from: r.fromStr, to: r.toStr }); }

  private async book(q: BooksQueryDto, u: AuthUser, modes: string[], title: string, withMode: boolean): Promise<Report> {
    if (!q.branchId) throw new BadRequestException('Choose a branch');
    this.dayBook.scope(u, q.branchId);
    const r = this.range(q, 'day'), from = r.fromStr;
    const entries = (await this.dayBook.entries([oid(q.branchId)], r.from, r.to)).filter(e => modes.includes(e.mode));
    let opening = 0;
    if (modes.includes('CASH')) opening = (await this.dayBook.openingFor(q.branchId, from)).openingPaise;
    else { const before = (await this.dayBook.entries([oid(q.branchId)], new Date('2000-01-01T00:00:00+05:30'), r.from)).filter(e => modes.includes(e.mode)); opening = before.reduce((s, e) => s + (e.direction === 'IN' ? e.amountPaise : -e.amountPaise), 0); }
    return buildCashBook(entries, { title, openingPaise: opening, from, to: r.toStr, withMode });
  }
  cashBook(q: BooksQueryDto, u: AuthUser) { return this.book(q, u, ['CASH'], 'Cash book', false); }
  digitalBook(q: BooksQueryDto, u: AuthUser) { return this.book(q, u, ['UPI', 'CARD', 'BANK'], 'UPI, card and bank book', true); }

  async incomeStatement(q: BooksQueryDto, u: AuthUser): Promise<Report> {
    const { r, inv, pur } = await this.load(q, u);
    const entries = await this.dayBook.entries(this.dayBook.scope(u, q.branchId), r.from, r.to);
    return buildIncomeStatement({ invoices: inv, purchases: pur, entries, from: r.fromStr, to: r.toStr });
  }

  /** Admin only: the balances across every branch right now. */
  async position(): Promise<Report> {
    const sum = async (m: Model<any>, field: string, match: any = {}) => (await m.aggregate([{ $match: match }, { $group: { _id: null, v: { $sum: `$${field}` } } }]))[0]?.v ?? 0;
    const [due, adv, lock, supPos, supNeg, supGold, supSilver, mg, ms, kg, ks, rg, rs] = await Promise.all([
      sum(this.custAccounts, 'duePaise'), sum(this.custAccounts, 'advancePaise'),
      this.goldLots.aggregate([{ $match: { status: 'ACTIVE' } }, { $group: { _id: null, v: { $sum: { $multiply: [{ $divide: ['$remainingMg', 1000] }, '$ratePerGramPaise'] } } } }]).then(a => Math.round(a[0]?.v ?? 0)),
      sum(this.suppliers, 'balancePaise', { balancePaise: { $gt: 0 } }), sum(this.suppliers, 'balancePaise', { balancePaise: { $lt: 0 } }),
      sum(this.suppliers, 'goldFineMg'), sum(this.suppliers, 'silverFineMg'), sum(this.metalAccounts, 'goldFineMg'), sum(this.metalAccounts, 'silverFineMg'),
      sum(this.karigarStock, 'fineMg', { metal: 'GOLD' }), sum(this.karigarStock, 'fineMg', { metal: 'SILVER' }), sum(this.rawStock, 'fineMg', { metal: 'GOLD' }), sum(this.rawStock, 'fineMg', { metal: 'SILVER' })]);
    return buildPosition({ customerDuePaise: due, customerAdvancePaise: adv, goldLockPaise: lock, supplierPayablePaise: supPos, supplierAdvancePaise: -supNeg, customerMetalGoldMg: mg, customerMetalSilverMg: ms,
      supplierGoldMg: supGold, supplierSilverMg: supSilver, karigarGoldMg: kg, karigarSilverMg: ks, rawGoldMg: rg, rawSilverMg: rs, asOf: istDay() });
  }
}
