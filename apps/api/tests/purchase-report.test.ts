import { beforeAll, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake } from './helpers/fake-collection';

let buildPurchaseReport: any, PurchaseReportService: any, periodLabel: any, periodExpr: any, maxDaysFor: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ buildPurchaseReport, PurchaseReportService } = await import('../src/modules/reports/purchase-report.service'));
  ({ periodLabel, periodExpr, maxDaysFor } = await import('../src/modules/reports/periods'));
});

describe('report periods', () => {
  it('financial year runs April to March, in India time', () => {
    expect(periodLabel(new Date('2026-04-01T00:00:00+05:30'), 'fy')).toBe('2026-27'); expect(periodLabel(new Date('2026-03-31T23:59:00+05:30'), 'fy')).toBe('2025-26');
    expect(periodLabel(new Date('2026-12-05T10:00:00+05:30'), 'fy')).toBe('2026-27'); expect(periodLabel(new Date('2027-01-15T10:00:00+05:30'), 'fy')).toBe('2026-27');
    expect(periodLabel(new Date('2099-03-01T00:00:00+05:30'), 'fy')).toBe('2098-99'); expect(periodLabel(new Date('2099-04-10T00:00:00+05:30'), 'fy')).toBe('2099-00');   // century turn
  });
  it('day, month and calendar year labels use India time too', () => {
    const d = new Date('2026-12-31T19:00:00Z');                                              // 00:30 on 1 Jan in India
    expect(periodLabel(d, 'day')).toBe('2027-01-01'); expect(periodLabel(d, 'month')).toBe('2027-01'); expect(periodLabel(d, 'year')).toBe('2027'); expect(periodLabel(d, 'fy')).toBe('2026-27');
  });
  it('the database expression builds the same label parts; yearly reports may span ten years', () => {
    expect(JSON.stringify(periodExpr('fy', '$x'))).toContain('Asia/Kolkata'); expect(periodExpr('month', '$x')).toEqual({ $dateToString: { format: '%Y-%m', date: '$x', timezone: 'Asia/Kolkata' } });
    expect(maxDaysFor('day')).toBe(366); expect(maxDaysFor('fy')).toBe(3660);
  });
});

describe('purchase report', () => {
  const A = new Types.ObjectId(), B = new Types.ObjectId(), S1 = new Types.ObjectId(), S2 = new Types.ObjectId();
  const names = { branches: new Map([[String(A), 'Main'], [String(B), 'Second']]), suppliers: new Map([[String(S1), 'Gold Traders'], [String(S2), 'Silver House']]) };
  const p = (date: string, o: any = {}) => ({ billDate: new Date(`${date}T12:00:00+05:30`), branchId: A, supplierId: S1, subtotalPaise: 100_000_00, gstPaise: 3_000_00, totalPaise: 103_000_00, paidPaise: 50_000_00, fineGoldMg: 0, fineSilverMg: 0, ...o });
  const rows = [p('2026-04-02'), p('2026-04-20', { supplierId: S2, totalPaise: 50_000_00, subtotalPaise: 48_500_00, gstPaise: 1_500_00, paidPaise: 50_000_00, fineSilverMg: 900_000 }), p('2027-02-10', { fineGoldMg: 91_600 }), p('2026-03-30', { branchId: B })];
  const opts = (o: any = {}) => ({ gran: 'month', groupBy: 'period', ...names, from: '2026-03-01', to: '2027-03-31', ...o });

  it('groups by month and branch with totals, input GST and what is left to pay', () => {
    const r = buildPurchaseReport(rows, opts());
    expect(r.rows.map((x: any) => [x.label, x.branch, x.bills])).toEqual([['2026-03', 'Second', 1], ['2026-04', 'Main', 2], ['2027-02', 'Main', 1]]);
    const apr = r.rows[1]; expect(apr).toMatchObject({ subtotalPaise: 148_500_00, gstPaise: 4_500_00, totalPaise: 153_000_00, paidPaise: 100_000_00, duePaise: 53_000_00, fineSilverMg: 900_000 });
    expect(r.totals).toMatchObject({ bills: 4, gstPaise: 10_500_00, fineGoldMg: 91_600, fineSilverMg: 900_000 }); expect(r.title).toBe('Monthly purchases');
  });
  it('financial-year grouping puts March 2026 in 2025-26 and April 2026 onward in 2026-27', () => {
    const r = buildPurchaseReport(rows, opts({ gran: 'fy' }));
    expect(r.rows.map((x: any) => [x.label, x.branch, x.bills])).toEqual([['2025-26', 'Second', 1], ['2026-27', 'Main', 3]]); expect(r.title).toBe('Financial-year purchases'); expect(r.columns[0].label).toBe('Financial year');
  });
  it('by supplier ignores the period', () => {
    const r = buildPurchaseReport(rows, opts({ groupBy: 'supplier' }));
    expect(r.rows.map((x: any) => [x.label, x.bills])).toEqual([['Gold Traders', 2], ['Gold Traders', 1], ['Silver House', 1]]);        // one row per supplier and branch (Main 2, Second 1)
    expect(r.rows.find((x: any) => x.label === 'Silver House')).toMatchObject({ bills: 1, totalPaise: 50_000_00 }); expect(r.title).toBe('Purchases by supplier');
  });
  it('an empty period gives an empty report', () => { expect(buildPurchaseReport([], opts())).toMatchObject({ rows: [], totals: { bills: 0, totalPaise: 0 } }); });

  it('the service leaves out cancelled purchases, keeps an owner to their branches, and limits the range', async () => {
    const model = new Fake(), sup = new Fake(), br = new Fake();
    await br.create([{ _id: A, name: 'Main' }, { _id: B, name: 'Second' }]); await sup.create([{ _id: S1, name: 'Gold Traders' }]);
    await model.create([{ ...p('2026-04-02'), status: 'ACTIVE' }, { ...p('2026-04-03'), status: 'CANCELLED' }, { ...p('2026-04-04', { branchId: B }), status: 'ACTIVE' }]);
    const svc = new PurchaseReportService(model as any, sup as any, br as any);
    const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'O', role: 'OWNER', branchIds: [String(A)] }, admin: AuthUser = { ...owner, role: 'ADMIN', branchIds: [] };
    expect((await svc.purchases({ from: '2026-04-01', to: '2026-04-30', granularity: 'month' }, owner)).totals.bills).toBe(1);           // own branch, not the cancelled one
    expect((await svc.purchases({ from: '2026-04-01', to: '2026-04-30', granularity: 'month' }, admin)).totals.bills).toBe(2);
    await expect(svc.purchases({ from: '2020-01-01', to: '2026-04-30', granularity: 'month' }, admin)).rejects.toThrow('limited to 366');
    await expect(svc.purchases({ from: '2020-01-01', to: '2026-04-30', granularity: 'fy' }, admin)).resolves.toBeTruthy();                  // yearly reports may be long
  });
});
