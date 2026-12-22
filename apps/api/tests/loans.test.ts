import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let LoansService: any, interestFor: any, addMonths: any, owedOn: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ LoansService, interestFor, addMonths, owedOn } = await import('../src/modules/loans/loans.service'));
});
const A = new Types.ObjectId().toHexString(), CUST = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
const other: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Other', role: 'OWNER', branchIds: [new Types.ObjectId().toHexString()] };
let loans: Fake, txns: Fake, svc: any, seq: number, registered: any;
beforeEach(() => {
  seq = 0; loans = new Fake(); txns = new Fake(); registered = {};
  const numbering: any = { next: async (_b: string, k: string) => `RNC1-${k}-2627-${String(++seq).padStart(6, '0')}` };
  const branches: any = { assertAllExist: async () => undefined, findOne: async () => ({ name: 'Main' }) };
  const customers: any = { findOne: async () => ({ name: 'Anita', mobile: '9876543210' }), names: async () => new Map() };
  const dayBook: any = { register: (n: string, f: any) => { registered[n] = f; } };
  svc = new LoansService(loans as any, txns as any, fakeConn(loans, txns) as any, numbering, branches, customers, dayBook);
  svc.onModuleInit();
});
// 20 g of 22K gold appraised at ₹1,40,000
const item = { description: 'Gold bangles', metal: 'GOLD' as const, karat: 22 as const, grossMg: 21_000, netMg: 20_000, valuePaise: 140_000_00 };
const dto = (o: any = {}) => ({ customerId: CUST, branchId: A, principalPaise: 100_000_00, ratePctPerMonth: 2, mode: 'UPI' as const, startDate: '2024-01-01', items: [item], ...o });

describe('interest maths', () => {
  it('simple interest per month on a 30-day month', () => {
    expect(interestFor(100_000_00, 2, '2024-01-01', '2024-01-31')).toBe(2_000_00);       // 30 days = one month = 2%
    expect(interestFor(100_000_00, 2, '2024-01-01', '2024-01-16')).toBe(1_000_00);       // half a month
    expect(interestFor(100_000_00, 2, '2024-01-10', '2024-01-10')).toBe(0); expect(interestFor(100_000_00, 2, '2024-02-01', '2024-01-01')).toBe(0);
  });
  it('month arithmetic never overflows into the next month', () => { expect(addMonths('2024-01-31', 1)).toBe('2024-02-29'); expect(addMonths('2025-01-31', 1)).toBe('2025-02-28'); expect(addMonths('2024-11-15', 12)).toBe('2025-11-15'); });
  it('what is owed = interest posted + interest accrued since', () => {
    expect(owedOn({ outstandingPaise: 100_000_00, ratePctPerMonth: 2, accruedUpTo: '2024-01-01', interestDuePaise: 500_00 }, '2024-01-31')).toMatchObject({ pendingInterestPaise: 2_000_00, interestDuePaise: 2_500_00, totalToClosePaise: 102_500_00 });
  });
});

describe('giving a loan', () => {
  it('records the loan, the pledged items and the money paid out', async () => {
    const l: any = await svc.create(dto(), owner);
    expect(l).toMatchObject({ principalPaise: 100_000_00, outstandingPaise: 100_000_00, totalValuePaise: 140_000_00, status: 'ACTIVE', maturityDate: '2025-01-01', accruedUpTo: '2024-01-01' });
    expect(l.items[0]).toMatchObject({ purityPct: 91.6, karat: 22 });
    expect(txns.docs[0]).toMatchObject({ kind: 'DISBURSE', amountPaise: 100_000_00, mode: 'UPI' });
  });
  it('limits the loan to a share of the pledged value (75%)', async () => {
    await expect(svc.create(dto({ principalPaise: 105_001_00 }), owner)).rejects.toThrow('at most 75%');
    await expect(svc.create(dto({ principalPaise: 105_000_00 }), owner)).resolves.toBeTruthy();
  });
  it('a large cash loan needs confirmation', async () => {
    await expect(svc.create(dto({ mode: 'CASH' }), owner)).rejects.toMatchObject({ response: { code: 'CASH_LIMIT' } });
    await expect(svc.create(dto({ mode: 'CASH', acknowledgeCashLimit: true }), owner)).resolves.toBeTruthy();
    await expect(svc.create(dto({ mode: 'CASH', principalPaise: 15_000_00 }), owner)).resolves.toBeTruthy();
  });
  it('validates weights and dates; another branch\'s owner cannot lend here', async () => {
    await expect(svc.create(dto({ items: [{ ...item, netMg: 22_000 }] }), owner)).rejects.toThrow('net weight');
    await expect(svc.create(dto({ startDate: '2999-01-01' }), owner)).rejects.toThrow('future');
    await expect(svc.create(dto(), other)).rejects.toThrow('Branch access denied');
  });
});

describe('repaying', () => {
  let id: string;
  beforeEach(async () => { id = String(((await svc.create(dto(), owner)) as any)._id); });
  it('interest builds up; a payment is split into interest and principal; interest then runs on what is left', async () => {
    const q = await svc.quote(id, owner, '2024-01-31'); expect(q).toMatchObject({ interestDuePaise: 2_000_00, totalToClosePaise: 102_000_00 });
    const l: any = await svc.pay(id, { interestPaise: 2_000_00, principalPaise: 40_000_00, mode: 'CASH', asOf: '2024-01-31' }, owner);
    expect(l).toMatchObject({ outstandingPaise: 60_000_00, interestDuePaise: 0, accruedUpTo: '2024-01-31', interestPaidPaise: 2_000_00, principalPaidPaise: 40_000_00 });
    expect(txns.docs.filter(t => t.kind === 'INTEREST' || t.kind === 'PRINCIPAL').map(t => [t.kind, t.amountPaise])).toEqual([['INTEREST', 2_000_00], ['PRINCIPAL', 40_000_00]]);
    expect((await svc.quote(id, owner, '2024-03-01')).interestDuePaise).toBe(Math.round((60_000_00 * 2 * 30) / 3000));   // 30 more days on ₹60,000 = ₹1,200
  });
  it('part-paid interest stays due and is carried forward', async () => {
    const l: any = await svc.pay(id, { interestPaise: 500_00, principalPaise: 0, mode: 'UPI', asOf: '2024-01-31' }, owner);
    expect(l.interestDuePaise).toBe(1_500_00); expect(l.outstandingPaise).toBe(100_000_00);
  });
  it('cannot pay more interest or principal than is owed, on a past date, or nothing', async () => {
    await expect(svc.pay(id, { interestPaise: 2_001_00, principalPaise: 0, mode: 'CASH', asOf: '2024-01-31' }, owner)).rejects.toThrow('Interest due');
    await expect(svc.pay(id, { interestPaise: 0, principalPaise: 100_001_00, mode: 'CASH', asOf: '2024-01-31' }, owner)).rejects.toThrow('Principal outstanding');
    await expect(svc.pay(id, { interestPaise: 0, principalPaise: 0, mode: 'CASH' }, owner)).rejects.toBeInstanceOf(BadRequestException);
    await svc.pay(id, { interestPaise: 0, principalPaise: 1_000_00, mode: 'CASH', asOf: '2024-02-10' }, owner);
    await expect(svc.pay(id, { interestPaise: 0, principalPaise: 1_000_00, mode: 'CASH', asOf: '2024-02-01' }, owner)).rejects.toThrow('already posted');
  });
  it('the pledged items are released only when everything is paid', async () => {
    await expect(svc.release(id, owner)).rejects.toThrow('still owed');
    const today = (await svc.quote(id, owner)).asOf, due = (await svc.quote(id, owner)).interestDuePaise;
    await svc.pay(id, { interestPaise: due, principalPaise: 100_000_00, mode: 'UPI', asOf: today }, owner);
    const done: any = await svc.release(id, owner);
    expect(done).toMatchObject({ status: 'CLOSED', outstandingPaise: 0 }); expect(txns.docs.at(-1)).toMatchObject({ kind: 'RELEASE' });
    await expect(svc.pay(id, { interestPaise: 0, principalPaise: 1, mode: 'CASH' }, owner)).rejects.toThrow('already closed');
    await expect(svc.release(id, owner)).rejects.toThrow('already closed');
  });
  it('only an active loan can be marked defaulted; items stay held', async () => {
    const admin: AuthUser = { ...owner, role: 'ADMIN' };
    expect(await svc.markDefault(id, 'no contact for 6 months', admin)).toMatchObject({ status: 'DEFAULTED' });
    await expect(svc.markDefault(id, 'again', admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.pay(id, { interestPaise: 0, principalPaise: 1_000_00, mode: 'CASH' }, admin)).resolves.toBeTruthy();   // can still be repaid
  });
  it('another branch\'s owner cannot touch it', async () => { await expect(svc.pay(id, { interestPaise: 0, principalPaise: 1_000_00, mode: 'CASH' }, other)).rejects.toThrow('Branch access denied'); });
});

describe('day book and reminders feed', () => {
  it('lending is money out, repayments are money in, with the payment mode', async () => {
    const l: any = await svc.create(dto(), owner);
    await svc.pay(String(l._id), { interestPaise: 0, principalPaise: 10_000_00, mode: 'CASH', asOf: '2024-01-15' }, owner);
    const rows = await registered.loans({ branchIds: [new Types.ObjectId(A)], from: new Date(0), to: new Date(Date.now() + 86_400_000) });
    expect(rows.map((r: any) => [r.direction, r.mode, r.amountPaise])).toEqual([['OUT', 'UPI', 100_000_00], ['IN', 'CASH', 10_000_00]]);
  });
  it('lists loans that are past their due date', async () => {
    await svc.create(dto(), owner);
    expect((await svc.dueRows(undefined, '2025-02-01', 7))[0]).toMatchObject({ overdue: true, maturityDate: '2025-01-01' });
    expect(await svc.dueRows(undefined, '2024-06-01', 7)).toHaveLength(0);
  });
});
