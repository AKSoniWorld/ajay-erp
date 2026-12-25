import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { AuthUser, loanPlan, monthlyInterest, rateForInterest, ratePctText } from '@ajay/shared';
import { buildReceiptDoc } from '../src/modules/print/docs';
import { Fake, fakeConn } from './helpers/fake-collection';

let LoansService: any, svc: any, seq: number;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ LoansService } = await import('../src/modules/loans/loans.service'));
});
const A = new Types.ObjectId().toHexString(), PHOTO = `/api/v1/uploads/${'a'.repeat(32)}.jpg`, money = (p: number) => `₹${p / 100}`;
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] }, other: AuthUser = { ...owner, branchIds: [] };
const item = { description: 'Gold bangles', metal: 'GOLD', karat: 22, grossMg: 21_000, netMg: 20_000, valuePaise: 140_000_00, photos: [PHOTO] };
const give = (o: any = {}) => svc.create({ customerId: new Types.ObjectId().toHexString(), branchId: A, principalPaise: 100_000_00, ratePctPerMonth: 2, mode: 'UPI', startDate: '2024-01-01', items: [item], ...o }, owner) as Promise<any>;
beforeEach(() => {
  seq = 0; const loans = new Fake(), txns = new Fake();
  svc = new LoansService(loans, txns, fakeConn(loans, txns), { next: async (_b: string, k: string) => `RNC1-${k}-${++seq}` }, { assertAllExist: async () => undefined, findOne: async () => ({ name: 'Main', address: 'Ranchi' }) },
    { findOne: async () => ({ name: 'Anita', mobile: '9876543210' }), names: async () => new Map() }, { register: () => undefined });
});

describe('interest amount and rate', () => {
  it('a typed amount per month comes back to the paisa', () => {
    for (const p of [7_000_000, 12_345_67, 99_999_999, 1_000_000_00]) for (const m of [p * 0.02, 1_500_00, 333_33, 1]) { const want = Math.round(m); expect(monthlyInterest(p, rateForInterest(p, want))).toBe(want); }
    expect(rateForInterest(0, 100)).toBe(0); expect(ratePctText(2)).toBe('2%'); expect(ratePctText(rateForInterest(7_000_000, 150_000))).toBe('2.143%');
  });
  it('shows what the loan costs until the due date, by the same rule as the books', async () => {
    expect(loanPlan(100_000_00, 2, '2023-01-01', '2024-01-01')).toEqual({ monthlyPaise: 2_000_00, days: 365, interestPaise: Math.round((100_000_00 * 2 * 365) / 3000), totalPaise: 100_000_00 + Math.round((100_000_00 * 2 * 365) / 3000) });
    const l = await give(), q = await svc.quote(String(l._id), owner, '2025-01-01');
    expect(q.interestDuePaise).toBe(loanPlan(100_000_00, 2, '2024-01-01', '2025-01-01').interestPaise);
  });
});

describe('slips', () => {
  const text = (d: any) => JSON.stringify(d);
  it('the pledge slip has the interest amounts and the photos', async () => {
    const l = await give(); expect(l.items[0].photos).toEqual([PHOTO]);
    const r = await svc.pledgeSlip(String(l._id), owner, money), rows = Object.fromEntries(r.slip.rows);
    expect(rows).toMatchObject({ 'Interest per month (30 days)': '₹2000', 'Due date': '01/01/2025', 'Interest until the due date (366 days)': '₹24400', 'Total to pay on the due date': '₹124400', 'Rate of interest': '2% per month (simple)' });
    expect(r.photos).toEqual([PHOTO]);
    const doc = text(buildReceiptDoc({ ...r.slip, branch: r.branch, customer: r.customer, images: ['data:image/jpeg;base64,AAAA'] }, { symbol: '₹', font: 'X' }));
    expect(doc).toContain('Loan amount given'); expect(doc).toContain('Pledged by: Anita (9876543210)'); expect(doc).toContain('data:image/jpeg'); expect(doc).not.toContain('Received from');
    expect(text(buildReceiptDoc({ ...r.slip, branch: r.branch, customer: r.customer, images: ['data:image/jpeg;base64,AAAA'] }, { symbol: '₹', font: 'X', paper: '80MM' }))).not.toContain('data:image');
  });
  it('every collection has its own slip with what is still open', async () => {
    const l = await give(), id = String(l._id);
    const a = await svc.pay(id, { interestPaise: 2_000_00, principalPaise: 40_000_00, mode: 'CASH', asOf: '2024-01-31' }, owner), b = await svc.pay(id, { interestPaise: 500_00, principalPaise: 0, mode: 'BANK', asOf: '2024-03-01' }, owner);
    expect(a.payment).toMatchObject({ interestPaise: 2_000_00, principalPaise: 40_000_00, principalAfterPaise: 60_000_00 }); expect(a.payment.voucherNo).not.toBe(b.payment.voucherNo);
    const s = await svc.paymentSlip(id, a.payment.voucherNo, owner, money);
    expect(s.slip).toMatchObject({ receiptNo: a.payment.voucherNo, amountPaise: 42_000_00 });
    expect(Object.fromEntries(s.slip.rows)).toMatchObject({ 'Interest received': '₹2000', 'Loan amount received': '₹40000', 'Loan amount still open': '₹60000', 'Interest still due': '₹0', 'Interest per month from now': '₹1200', 'Pledged items': 'Gold bangles' });
    const t = Object.fromEntries((await svc.paymentSlip(id, b.payment.voucherNo, owner, money)).slip.rows) as any;
    expect(t).toMatchObject({ 'Interest received': '₹500', 'Interest still due': '₹700', 'Paid by': 'Bank / cheque' }); expect(t['Loan amount received']).toBeUndefined();
    expect(text(buildReceiptDoc({ ...s.slip, branch: s.branch, customer: s.customer }, { symbol: '₹', font: 'X' }))).toContain('Received from: Anita');
  });
  it('the last one says that the loan is paid; other branches and wrong numbers get nothing', async () => {
    const l = await give(), id = String(l._id), last = await svc.pay(id, { interestPaise: 2_000_00, principalPaise: 100_000_00, mode: 'UPI', asOf: '2024-01-31' }, owner);
    expect((await svc.paymentSlip(id, last.payment.voucherNo, owner, money)).slip.note).toBe('This loan is fully paid.');
    await expect(svc.paymentSlip(id, 'RNC1-LR-99', owner, money)).rejects.toThrow('No payment'); await expect(svc.paymentSlip(id, last.payment.voucherNo, other, money)).rejects.toThrow('Branch access denied');
    await expect(svc.paymentSlip(id, 'RNC1-LR-2', owner, money)).rejects.toThrow('No payment');       // the number of the pay-out
  });
});
