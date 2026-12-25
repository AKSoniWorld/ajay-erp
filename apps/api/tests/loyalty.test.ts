import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let LoyaltyService: any, pointsFor: any, calculate: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ LoyaltyService, pointsFor } = await import('../src/modules/loyalty/loyalty.service'));
  ({ calculate } = await import('../src/engines/pricing.engine'));
});
const C = new Types.ObjectId().toHexString(), INV = new Types.ObjectId().toHexString(), BR = new Types.ObjectId().toHexString(), ACT = new Types.ObjectId().toHexString();
const admin: AuthUser = { id: ACT, name: 'Admin', role: 'ADMIN', branchIds: [] };
let accounts: Fake, ledger: Fake, cfg: Fake, svc: any;
beforeEach(() => { accounts = new Fake(); ledger = new Fake(); cfg = new Fake(); svc = new LoyaltyService(accounts as any, ledger as any, cfg as any, fakeConn(accounts, ledger) as any); });
const earn = (taxablePaise: number, inv = INV) => svc.earn({ customerId: C, taxablePaise, invoiceId: inv, invoiceNumber: 'RNC1-2627-000001', branchId: BR, actorId: ACT }, {} as any);
const redeem = (points: number) => svc.redeem({ customerId: C, points, valuePaise: points * 100, invoiceId: INV, invoiceNumber: 'I2', branchId: BR, actorId: ACT }, {} as any);

describe('earning', () => {
  it('1 point per ₹100 of taxable value, whole points only', async () => {
    expect(pointsFor(9_999_99, 1)).toBe(99); expect(pointsFor(5_000_00, 1)).toBe(50); expect(pointsFor(99_99, 1)).toBe(0); expect(pointsFor(10_000_00, 2.5)).toBe(250);
    expect(await earn(75_000_00)).toBe(750);
    expect(await svc.balance(C)).toMatchObject({ points: 750, lifetimeEarned: 750, valuePaise: 75_000 });
    expect(ledger.docs[0]).toMatchObject({ kind: 'EARN', points: 750, balanceAfter: 750, basePaise: 75_000_00 });
  });
  it('the owner can change the rules; switched off = nothing earned', async () => {
    await svc.updateRules({ earnPointsPer100: 2 }); expect(await earn(10_000_00)).toBe(200);
    await svc.updateRules({ enabled: false }); expect(await earn(10_000_00, new Types.ObjectId().toHexString())).toBe(0);
    expect(await svc.previewEarn(10_000_00, C)).toBe(0);
  });
});

describe('using points on a bill', () => {
  beforeEach(async () => { await earn(75_000_00); });                                               // 750 points = ₹750
  it('checks balance, the minimum, and the share of the bill points may pay for', async () => {
    expect(await svc.checkRedeem(0, C, 1_00_000_00)).toEqual({ points: 0, valuePaise: 0 });
    expect(await svc.checkRedeem(500, C, 1_00_000_00)).toEqual({ points: 500, valuePaise: 50_000 });
    await expect(svc.checkRedeem(800, C, 10_000_000)).rejects.toThrow('only 750');
    await expect(svc.checkRedeem(50, C, 10_000_000)).rejects.toThrow('At least 100');
    await expect(svc.checkRedeem(500, C, 1_000_00)).rejects.toThrow('at most 20%');                  // ₹1,000 bill: points can pay at most ₹200
    await expect(svc.checkRedeem(100, undefined, 10_000_000)).rejects.toThrow('Select the customer');
  });
  it('points are taken once; they can never go below zero or be spent twice', async () => {
    await redeem(500); expect((await svc.balance(C)).points).toBe(250);
    await expect(redeem(300)).rejects.toBeInstanceOf(BadRequestException);
    expect((await svc.balance(C)).points).toBe(250);
    expect(ledger.docs.filter(l => l.kind === 'REDEEM')).toHaveLength(1);
  });
  it('a credit note takes back the points that bill earned — as far as the customer still has them', async () => {
    await redeem(700);                                                                              // only 50 left
    expect(await svc.reverseEarn({ customerId: C, points: 750, invoiceId: INV, creditNoteNumber: 'CN1', branchId: BR, actorId: ACT }, {} as any)).toBe(50);
    expect((await svc.balance(C)).points).toBe(0);
    expect(ledger.docs.at(-1)).toMatchObject({ kind: 'REVERSE_EARN', points: -50 }); expect(ledger.docs.at(-1).note).toContain('50 of 750');
  });
  it('admin adjustments keep the balance at zero or above', async () => {
    expect((await svc.adjust({ customerId: C, points: 100, reason: 'goodwill' }, admin)).points).toBe(850);
    await expect(svc.adjust({ customerId: C, points: -900, reason: 'too much' }, admin)).rejects.toThrow('does not have that many');
    expect((await svc.adjust({ customerId: C, points: -850, reason: 'reset' }, admin)).points).toBe(0);
  });
});

describe('on the bill', () => {
  const lines = [{ name: 'Chain', sku: 'G1', metalValue: 70_000_00, making: 5_000_00 }];
  it('points pay part of what is payable after tax; GST and making stay as they were', () => {
    const a = calculate({ lines }), b = calculate({ lines, loyaltyAdjustment: 500_00 });
    expect(b.gst).toBe(a.gst); expect(b.taxable).toBe(a.taxable); expect(b.making).toBe(5_000_00);
    expect(b.finalPayable).toBe(a.finalPayable - 500_00); expect(b.loyalty).toBe(500_00);
  });
  it('points worth more than the bill are refused', () => { expect(() => calculate({ lines, loyaltyAdjustment: 99_000_00 })).toThrow('worth more than the payable'); });
});
