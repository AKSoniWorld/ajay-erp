import { beforeAll, describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { Fake } from './helpers/fake-collection';

let C: any, BooksService: any, DayBookService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  C = await import('../src/modules/books/books-calc'); ({ BooksService } = await import('../src/modules/books/books.service')); ({ DayBookService } = await import('../src/modules/daybook/daybook.service'));
});
const at = (d: string) => new Date(`${d}T12:00:00+05:30`);
const sale = (d: string, taxable: number, o: any = {}) => ({ finalizedAt: at(d), type: 'SALE', taxMode: 'GST', totals: { taxable, cgst: Math.round(taxable * 0.015), sgst: Math.round(taxable * 0.015), gst: Math.round(taxable * 0.03) }, ...o });
const credit = (d: string, taxable: number) => ({ finalizedAt: at(d), type: 'CREDIT_NOTE', taxMode: 'GST', totals: { taxable: -taxable, cgst: -Math.round(taxable * 0.015), sgst: -Math.round(taxable * 0.015), gst: -Math.round(taxable * 0.03) } });

describe('GST summary', () => {
  it('collected (net of credit notes) less paid on purchases, by month; bills of supply apart', () => {
    const inv = [sale('2026-10-05', 100_000_00), sale('2026-10-20', 50_000_00), credit('2026-10-25', 10_000_00), sale('2026-11-02', 200_000_00), sale('2026-11-03', 30_000_00, { taxMode: 'NON_GST', totals: { taxable: 30_000_00, gst: 0 } })];
    const pur = [{ billDate: at('2026-10-10'), gstPaise: 2_400_00 }, { billDate: at('2026-11-15'), gstPaise: 300_00 }];
    const r = C.buildGstSummary(inv, pur, { gran: 'month', from: '2026-10-01', to: '2026-11-30' });
    expect(r.rows.map((x: any) => x.period)).toEqual(['2026-10', '2026-11']);
    expect(r.rows[0]).toMatchObject({ taxablePaise: 140_000_00, outputPaise: 4_200_00, inputPaise: 2_400_00, payablePaise: 1_800_00, supplyPaise: 0 });
    expect(r.rows[1]).toMatchObject({ taxablePaise: 200_000_00, outputPaise: 6_000_00, inputPaise: 300_00, payablePaise: 5_700_00, supplyPaise: 30_000_00 });
    expect(r.rows[0].cgstPaise + r.rows[0].sgstPaise).toBe(r.rows[0].outputPaise);
    expect(r.totals).toMatchObject({ outputPaise: 10_200_00, inputPaise: 2_700_00, payablePaise: 7_500_00 });
  });
  it('financial-year grouping and an empty period', () => {
    expect(C.buildGstSummary([sale('2026-03-31', 1_000_00), sale('2026-04-01', 2_000_00)], [], { gran: 'fy', from: 'a', to: 'b' }).rows.map((x: any) => x.period)).toEqual(['2025-26', '2026-27']);
    expect(C.buildGstSummary([], [], { gran: 'day', from: 'a', to: 'b' })).toMatchObject({ rows: [], totals: { payablePaise: 0 } });
  });
});

describe('HSN summary', () => {
  const line = (hsn: string, metalValue: number, making: number, qty = 1) => ({ hsn, metalValue, making, qty });
  it('shares a bill over its lines so the parts add up exactly', () => {
    const inv = [{ ...sale('2026-10-05', 100_001), lines: [line('7113', 30_000, 3_000), line('7113', 20_000, 1_000), line('7114', 40_000, 6_000, 2)] }];
    const r = C.buildHsnSummary(inv, { from: 'a', to: 'b' });
    expect(r.rows.map((x: any) => [x.hsn, x.qty])).toEqual([['7113', 2], ['7114', 2]]);
    expect(r.totals.taxablePaise).toBe(100_001); expect(r.totals.taxPaise).toBe(inv[0].totals.gst);
  });
  it('credit notes subtract; bills of supply and bills without lines are left out', () => {
    const inv = [{ ...sale('2026-10-05', 100_000), lines: [line('7113', 100_000, 0)] }, { ...credit('2026-10-06', 40_000), lines: [line('7113', 40_000, 0)] },
      { ...sale('2026-10-07', 5_000, { taxMode: 'NON_GST' }), lines: [line('7113', 5_000, 0)] }, sale('2026-10-08', 9_000)];
    expect(C.buildHsnSummary(inv, { from: 'a', to: 'b' }).rows).toEqual([{ hsn: '7113', qty: 0, taxablePaise: 60_000, taxPaise: 1_800 }]);
  });
});

describe('cash book', () => {
  const e = (d: string, h: string, direction: 'IN' | 'OUT', amountPaise: number, label: string) => ({ at: new Date(`${d}T${h}:00+05:30`), label, direction, amountPaise });
  it('opening balance, then a running balance in time order', () => {
    const r = C.buildCashBook([e('2026-12-02', '15:00', 'OUT', 400_00, 'Tea'), e('2026-12-01', '10:00', 'IN', 50_000_00, 'Sale'), e('2026-12-01', '12:00', 'OUT', 10_000_00, 'Supplier')], { title: 'Cash book', openingPaise: 5_000_00, from: '2026-12-01', to: '2026-12-02' });
    expect(r.rows.map((x: any) => x.balancePaise)).toEqual([5_000_00, 55_000_00, 45_000_00, 44_600_00]);
    expect(r.rows[1].time).toBe('2026-12-01 10:00'); expect(r.totals).toEqual({ inPaise: 50_000_00, outPaise: 10_400_00, balancePaise: 44_600_00 });
  });
  it('the UPI/card book has a mode column', () => { expect(C.buildCashBook([], { title: 'x', openingPaise: 0, from: 'a', to: 'b', withMode: true }).columns.map((c: any) => c.key)).toContain('mode'); });
});

describe('income and spending', () => {
  it('sales less returns, spending by category, GST kept apart, and clearly not a profit figure', () => {
    const ent = (source: string, label: string, amountPaise: number) => ({ source, label, direction: 'OUT', amountPaise });
    const r = C.buildIncomeStatement({ invoices: [sale('2026-12-01', 100_000_00), credit('2026-12-02', 10_000_00), sale('2026-12-03', 20_000_00, { taxMode: 'NON_GST', totals: { taxable: 20_000_00, gst: 0 } })],
      purchases: [{ billDate: at('2026-12-01'), subtotalPaise: 60_000_00, gstPaise: 1_800_00 }],
      entries: [ent('EXPENSE', 'Expense — Rent', 15_000_00), ent('EXPENSE', 'Expense — Tea', 400_00), ent('EXPENSE', 'Expense — Rent', 1_000_00), ent('EXPENSE', 'Expense', 200_00), ent('OTHER_IN', 'Cash in', 5_000_00), ent('KARIGAR', 'Karigar payment', 3_000_00), ent('LOAN', 'Loan interest received', 2_500_00), ent('LOAN', 'Loan given', 9_000_00)],
      from: '2026-12-01', to: '2026-12-31' });
    const row = (l: string) => r.rows.find((x: any) => x.label === l)?.amountPaise;
    expect(row('Sales (before GST, after returns)')).toBe(110_000_00); expect(row('Shop expense — Rent')).toBe(16_000_00); expect(row('Shop expense — Other expenses')).toBe(200_00);
    expect(row('GST collected on sales')).toBe(2_700_00); expect(row('GST paid on purchases')).toBe(1_800_00);
    expect(r.totals).toEqual({ incomePaise: 117_500_00, spendingPaise: 60_000_00 + 3_000_00 + 16_600_00, differencePaise: 117_500_00 - 79_600_00 });
    expect(r.title).not.toMatch(/profit/i); expect(r.meta.note).toContain('not a profit-and-loss');
  });
});

describe('balances today', () => {
  it('adds what is owed each way', () => {
    const r = C.buildPosition({ customerDuePaise: 50_000_00, customerAdvancePaise: 20_000_00, goldLockPaise: 30_000_00, supplierPayablePaise: 80_000_00, supplierAdvancePaise: 6_000_00,
      customerMetalGoldMg: 90_000, customerMetalSilverMg: 0, supplierGoldMg: 10_000, supplierSilverMg: 0, karigarGoldMg: 55_000, karigarSilverMg: 0, rawGoldMg: 120_000, rawSilverMg: 5_000, asOf: '2026-12-22' });
    expect(r.totals).toEqual({ owedToShopPaise: 56_000_00, shopOwesPaise: 130_000_00, netPaise: -74_000_00 });
    expect(r.rows.find((x: any) => x.label === 'Gold with karigars (fine)').weightMg).toBe(55_000); expect(r.rows.filter((x: any) => x.group === 'Metal the shop owes')).toHaveLength(4);
  });
});

describe('the service', () => {
  const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString();
  const owner: any = { id: new Types.ObjectId().toHexString(), name: 'O', role: 'OWNER', branchIds: [A] };
  const make = async () => {
    const invoices = new Fake(), purchases = new Fake(), none: any = new Fake();
    await invoices.create([{ status: 'FINAL', type: 'SALE', taxMode: 'GST', branchId: new Types.ObjectId(A), finalizedAt: at('2026-12-05'), totals: { taxable: 100_000_00, cgst: 1_500_00, sgst: 1_500_00, gst: 3_000_00 } },
      { status: 'FINAL', type: 'SALE', taxMode: 'GST', branchId: new Types.ObjectId(B), finalizedAt: at('2026-12-06'), totals: { taxable: 999_00, cgst: 0, sgst: 0, gst: 0 } },
      { status: 'DRAFT', type: 'SALE', taxMode: 'GST', branchId: new Types.ObjectId(A), finalizedAt: at('2026-12-07'), totals: { taxable: 1, gst: 0 } }]);
    await purchases.create([{ status: 'ACTIVE', branchId: new Types.ObjectId(A), billDate: at('2026-12-04'), subtotalPaise: 10_000_00, gstPaise: 300_00 }, { status: 'CANCELLED', branchId: new Types.ObjectId(A), billDate: at('2026-12-04'), subtotalPaise: 1, gstPaise: 999_00 }]);
    return new BooksService(invoices as any, purchases as any, none, none, none, none, none, none, { scope: DayBookService.prototype.scope } as any);
  };
  it('uses only final bills and active purchases of the user\'s own branch', async () => {
    const r = await (await make()).gstSummary({ from: '2026-12-01', to: '2026-12-31', granularity: 'month' }, owner);
    expect(r.totals).toMatchObject({ taxablePaise: 100_000_00, outputPaise: 3_000_00, inputPaise: 300_00, payablePaise: 2_700_00 });
  });
  it('refuses another branch, a missing cash-book branch, and a range that is too long', async () => {
    const svc = await make();
    await expect(svc.gstSummary({ from: '2026-12-01', to: '2026-12-31', branchId: B }, owner)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.cashBook({ from: '2026-12-01', to: '2026-12-31' }, owner)).rejects.toThrow('Choose a branch');
    await expect(svc.gstSummary({ from: '2020-01-01', to: '2026-12-31', granularity: 'month' }, owner)).rejects.toThrow('limited to 366');
    await expect(svc.gstSummary({ from: '2020-01-01', to: '2026-12-31', granularity: 'fy' }, owner)).resolves.toBeTruthy();
  });
});
