import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let DayBookService: any, dayStart: any, nextDay: any, istDay: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ DayBookService, dayStart, nextDay, istDay } = await import('../src/modules/daybook/daybook.service'));
});
const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
const admin: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Admin', role: 'ADMIN', branchIds: [] };
let openings: Fake, closes: Fake, cash: Fake, svc: any, all: any[];
const e = (day: string, hhmm: string, o: any) => ({ at: new Date(`${day}T${hhmm}:00+05:30`), source: 'X', label: 'Sale', mode: 'CASH', direction: 'IN', amountPaise: 0, branchId: A, ...o });
beforeEach(() => {
  openings = new Fake(); closes = new Fake(); cash = new Fake(); all = [];
  const numbering: any = { next: async () => 'RNC1-EX-2627-000001' };
  const branches: any = { findOne: async () => ({ name: 'Main' }), list: async () => [{ _id: new Types.ObjectId(A), name: 'Main' }] };
  const none: any = new Fake();
  svc = new DayBookService(none, none, none, none, none, none, none, cash as any, openings as any, closes as any, numbering, branches, fakeConn(cash) as any);
  svc.entries = async (_ids: any, from: Date, to: Date) => all.filter(x => x.at >= from && x.at < to).sort((a, b) => +a.at - +b.at);   // the sources are tested elsewhere: here the book itself
});

describe('IST day boundaries', () => {
  it('a day runs from midnight to midnight in India', () => {
    expect(dayStart('2026-11-28').toISOString()).toBe('2026-11-27T18:30:00.000Z'); expect(nextDay('2026-11-28').toISOString()).toBe('2026-11-28T18:30:00.000Z');
    expect(istDay(new Date('2026-11-27T18:31:00Z'))).toBe('2026-11-28');
  });
});

describe('day book', () => {
  beforeEach(() => { all.push(e('2026-11-28', '10:00', { label: 'Sale', amountPaise: 50_000_00 }), e('2026-11-28', '11:00', { label: 'Sale', mode: 'UPI', amountPaise: 20_000_00 }), e('2026-11-28', '15:00', { label: 'Supplier payment', direction: 'OUT', amountPaise: 10_000_00 }), e('2026-11-29', '09:00', { label: 'Sale', amountPaise: 1_00 })); });
  it('lists every movement of the period in time order with money in, money out and the net', async () => {
    const r = await svc.dayBook(owner, { from: '2026-11-28', to: '2026-11-28' });
    expect(r.rows.map((x: any) => x.label)).toEqual(['Sale', 'Sale', 'Supplier payment']);
    expect(r.rows[0]).toMatchObject({ time: '2026-11-28 10:00', inPaise: 50_000_00, outPaise: 0 }); expect(r.totals).toEqual({ inPaise: 70_000_00, outPaise: 10_000_00, netPaise: 60_000_00 });
  });
  it('can show only one payment mode; a reversed range is refused', async () => {
    expect((await svc.dayBook(owner, { from: '2026-11-28', to: '2026-11-28', mode: 'UPI' })).totals).toEqual({ inPaise: 20_000_00, outPaise: 0, netPaise: 20_000_00 });
    await expect(svc.dayBook(owner, { from: '2026-11-29', to: '2026-11-28' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('an owner sees only own branches; naming another is refused', () => {
    expect(() => svc.scope(owner, B)).toThrow(ForbiddenException); expect(svc.scope(owner)!.map(String)).toEqual([A]); expect(svc.scope(admin)).toBeUndefined();
  });
});

describe('daily cash report', () => {
  beforeEach(() => { all.push(
    e('2026-11-27', '10:00', { amountPaise: 30_000_00 }), e('2026-11-27', '12:00', { direction: 'OUT', amountPaise: 5_000_00 }), e('2026-11-27', '13:00', { mode: 'UPI', amountPaise: 99_000_00 }),   // yesterday: cash +25,000 (UPI is not cash)
    e('2026-11-28', '10:00', { label: 'Sale', amountPaise: 50_000_00 }), e('2026-11-28', '11:00', { label: 'Sale', mode: 'UPI', amountPaise: 20_000_00 }),
    e('2026-11-28', '14:00', { label: 'Expense — Tea', direction: 'OUT', amountPaise: 400_00 }), e('2026-11-28', '15:00', { label: 'Supplier payment', direction: 'OUT', amountPaise: 10_000_00 })); });
  it('opening + cash received − cash paid = expected closing; UPI and card are reported but not counted as cash', async () => {
    await svc.setOpening({ branchId: A, date: '2026-11-27', amountPaise: 10_000_00 }, owner);
    const r = await svc.cashReport(owner, A, '2026-11-28');
    expect(r).toMatchObject({ openingPaise: 35_000_00, openingSet: true, expectedClosingPaise: 35_000_00 + 50_000_00 - 10_400_00 });     // 10,000 + 30,000 − 5,000 yesterday
    expect(r.cash.inPaise).toBe(50_000_00); expect(r.cash.outPaise).toBe(10_400_00); expect(r.digital).toMatchObject({ upiInPaise: 20_000_00 });
    expect(r.cash.out.map((x: any) => x.label)).toEqual(['Supplier payment', 'Expense — Tea']);
  });
  it('without an opening figure it counts from the first entry and says so', async () => {
    const r = await svc.cashReport(owner, A, '2026-11-28'); expect(r).toMatchObject({ openingPaise: 25_000_00, openingSet: false });
    expect(svc.cashReportAsReport(r).meta.note).toContain('No opening cash');
    await svc.setOpening({ branchId: A, date: '2026-11-28', amountPaise: 1 }, owner);
    await expect(svc.cashReport(owner, A, '2026-11-27')).rejects.toThrow('on or after');
  });
  it('closing the day records counted cash and the difference', async () => {
    const r = await svc.closeDay({ branchId: A, day: '2026-11-28', countedPaise: 64_000_00, note: 'drawer count' }, owner);
    expect(r.close).toMatchObject({ expectedPaise: 64_600_00, countedPaise: 64_000_00, variancePaise: -600_00 });
    const again = await svc.closeDay({ branchId: A, day: '2026-11-28', countedPaise: 64_600_00 }, owner);
    expect(again.close.variancePaise).toBe(0); expect(closes.docs).toHaveLength(1);                 // one record per branch and day
  });
  it('another branch is not available to an owner', async () => { await expect(svc.cashReport(owner, B, '2026-11-28')).rejects.toBeInstanceOf(ForbiddenException); });
});

describe('expenses and other cash entries', () => {
  it('records an expense with a voucher number; future dates are refused', async () => {
    const x = await svc.createEntry({ branchId: A, kind: 'EXPENSE', mode: 'CASH', amountPaise: 400_00, category: 'Tea' }, owner);
    expect(x).toMatchObject({ voucherNo: 'RNC1-EX-2627-000001', status: 'ACTIVE', day: istDay() });
    await expect(svc.createEntry({ branchId: A, day: '2999-01-01', kind: 'EXPENSE', mode: 'CASH', amountPaise: 100 }, owner)).rejects.toThrow('future');
  });
  it('a voided entry is kept; once the day is closed only an admin can void', async () => {
    const x: any = await svc.createEntry({ branchId: A, kind: 'EXPENSE', mode: 'CASH', amountPaise: 400_00 }, owner);
    await svc.closeDay({ branchId: A, day: istDay(), countedPaise: 0 }, owner);
    await expect(svc.voidEntry(String(x._id), 'wrong', owner)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await svc.voidEntry(String(x._id), 'entered twice', admin)).toMatchObject({ status: 'VOID' });
    await expect(svc.voidEntry(String(x._id), 'again', admin)).rejects.toThrow('Already void');
    expect(cash.docs).toHaveLength(1);
  });
});
