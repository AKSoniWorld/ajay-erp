import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { istRange } from '../../common/utils/time';
import { Branch } from '../branches/branch.schema';
import { Purchase, Supplier } from '../suppliers/supplier.schema';
import { GRAN_COLUMN, GRAN_NAME, Gran, maxDaysFor, periodLabel } from './periods';
import { Report } from './report.types';

const oid = (s: any) => new Types.ObjectId(String(s));
const MAX_PURCHASES = 20_000;
export interface PurchaseRow { billDate: Date; branchId: any; supplierId: any; subtotalPaise: number; gstPaise: number; totalPaise: number; paidPaise: number; fineGoldMg: number; fineSilverMg: number }

/** Pure: group purchases into report rows (cancelled ones must already be left out). */
export function buildPurchaseReport(rows: PurchaseRow[], o: { gran: Gran; groupBy: 'period' | 'supplier'; branches: Map<string, string>; suppliers: Map<string, string>; from: string; to: string }): Report {
  const by = new Map<string, any>();
  for (const p of rows) {
    const label = o.groupBy === 'supplier' ? (o.suppliers.get(String(p.supplierId)) ?? 'Unknown supplier') : periodLabel(p.billDate, o.gran), br = String(p.branchId), key = `${label}|${br}`;
    const r = by.get(key) ?? { label, branch: o.branches.get(br) ?? '', bills: 0, subtotalPaise: 0, gstPaise: 0, totalPaise: 0, paidPaise: 0, fineGoldMg: 0, fineSilverMg: 0 };
    r.bills++; r.subtotalPaise += p.subtotalPaise; r.gstPaise += p.gstPaise ?? 0; r.totalPaise += p.totalPaise; r.paidPaise += p.paidPaise ?? 0; r.fineGoldMg += p.fineGoldMg ?? 0; r.fineSilverMg += p.fineSilverMg ?? 0;
    by.set(key, r);
  }
  const out = [...by.values()].sort((a, b) => a.label.localeCompare(b.label) || a.branch.localeCompare(b.branch)).map(r => ({ ...r, duePaise: r.totalPaise - r.paidPaise }));
  const sum = (k: string) => out.reduce((s, r) => s + (r[k] ?? 0), 0);
  return { title: o.groupBy === 'supplier' ? 'Purchases by supplier' : `${GRAN_NAME[o.gran]} purchases`, period: { from: o.from, to: o.to },
    columns: [{ key: 'label', label: o.groupBy === 'supplier' ? 'Supplier' : GRAN_COLUMN[o.gran], type: 'text' }, { key: 'branch', label: 'Branch', type: 'text' }, { key: 'bills', label: 'Bills', type: 'int' },
      { key: 'subtotalPaise', label: 'Value (before GST)', type: 'money' }, { key: 'gstPaise', label: 'Input GST', type: 'money' }, { key: 'totalPaise', label: 'Bill total', type: 'money' },
      { key: 'paidPaise', label: 'Paid at entry', type: 'money' }, { key: 'duePaise', label: 'Left to pay', type: 'money' }, { key: 'fineGoldMg', label: 'Fine gold owed', type: 'weight' }, { key: 'fineSilverMg', label: 'Fine silver owed', type: 'weight' }],
    rows: out, totals: { bills: sum('bills'), subtotalPaise: sum('subtotalPaise'), gstPaise: sum('gstPaise'), totalPaise: sum('totalPaise'), paidPaise: sum('paidPaise'), duePaise: sum('duePaise'), fineGoldMg: sum('fineGoldMg'), fineSilverMg: sum('fineSilverMg') },
    meta: { note: 'Bills from suppliers, by the date on the supplier\'s bill. Cancelled purchases are left out. "Left to pay" is what was not paid when the bill was entered; payments made later are in the supplier ledger.' } };
}

/** What was bought from suppliers: by day, month, year or financial year, or by supplier. */
@Injectable()
export class PurchaseReportService {
  constructor(@InjectModel(Purchase.name) private model: Model<Purchase>, @InjectModel(Supplier.name) private suppliers: Model<Supplier>, @InjectModel(Branch.name) private branches: Model<Branch>) {}

  async purchases(q: { from?: string; to?: string; branchId?: string; supplierId?: string; granularity?: Gran; groupBy?: 'period' | 'supplier' }, user: AuthUser): Promise<Report> {
    const gran = q.granularity ?? 'day', r = istRange(q.from, q.to);
    if (!r.valid || r.from >= r.to) throw new BadRequestException('Invalid date range');
    if (r.to.getTime() - r.from.getTime() > maxDaysFor(gran) * 86_400_000) throw new BadRequestException(`Date range is limited to ${maxDaysFor(gran)} days for this grouping`);
    const f: Record<string, any> = { status: 'ACTIVE', billDate: { $gte: r.from, $lt: r.to } };
    if (q.branchId) f.branchId = oid(q.branchId); else if (user.role !== 'ADMIN') f.branchId = { $in: user.branchIds.map(oid) };
    if (q.supplierId) f.supplierId = oid(q.supplierId);
    const rows = await this.model.find(f).select('billDate branchId supplierId subtotalPaise gstPaise totalPaise paidPaise fineGoldMg fineSilverMg').limit(MAX_PURCHASES + 1).lean();
    if (rows.length > MAX_PURCHASES) throw new BadRequestException('Too many purchases for one report — narrow the dates or pick a branch');
    const [br, su] = await Promise.all([this.branches.find().select('name').lean(), this.suppliers.find().select('name').lean()]);
    return buildPurchaseReport(rows as any, { gran, groupBy: q.groupBy ?? 'period', branches: new Map(br.map(b => [String(b._id), b.name])), suppliers: new Map(su.map(s => [String(s._id), s.name])), from: r.fromStr, to: r.toStr });
  }
}
