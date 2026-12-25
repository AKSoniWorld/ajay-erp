import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let MetalService: any, impliedFineRate: any, metalValue: any, calculate: any, toCustomerInvoice: any, buildInvoiceDoc: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ MetalService, impliedFineRate, metalValue } = await import('../src/modules/metal/metal.service'));
  ({ calculate, toCustomerInvoice } = await import('../src/engines/pricing.engine'));
  ({ buildInvoiceDoc } = await import('../src/modules/print/docs'));
});
const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString(), CUST = new Types.ObjectId().toHexString(), INV = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] }, admin: AuthUser = { ...owner, role: 'ADMIN', branchIds: [] };
let accounts: Fake, ledger: Fake, transfers: Fake, svc: any, rawCalls: any[], rawStock: Record<string, { net: number; fine: number }>, seq: number;
beforeEach(() => {
  accounts = new Fake(); ledger = new Fake(); transfers = new Fake(); rawCalls = []; rawStock = {}; seq = 0;
  // stand-in for RawInventoryService.move: same guard (a branch cannot go below zero)
  const raw: any = { move: async (i: any) => { const k = `${i.branchId}|${i.metal}`, s = rawStock[k] ?? { net: 0, fine: 0 }; if (s.net + i.netMg < 0 || s.fine + i.fineMg < 0) throw new BadRequestException('Not enough raw metal at that branch'); rawStock[k] = { net: s.net + i.netMg, fine: s.fine + i.fineMg }; rawCalls.push(i); } };
  const numbering: any = { next: async (_b: string, k: string) => `RNC1-${k}-2627-${String(++seq).padStart(6, '0')}` }, branches: any = { assertAllExist: async () => undefined }, customers: any = { findOne: async () => ({}) };
  svc = new MetalService(accounts as any, ledger as any, transfers as any, fakeConn(accounts, ledger, transfers) as any, raw, numbering, branches, customers);
});
const deposit = (o: any = {}) => svc.deposit({ customerId: CUST, branchId: A, metal: 'GOLD', karat: 22, netMg: 10_000, ...o }, owner);
const withdraw = (o: any = {}) => svc.withdraw({ customerId: CUST, branchId: A, metal: 'GOLD', karat: 22, netMg: 5_000, ...o }, owner);

describe('customer metal account', () => {
  it('10 g of 22K gold in = 9.160 g fine in the account, and the metal is added to the branch\'s raw stock', async () => {
    const r = await deposit(); expect(r.balance).toEqual({ goldFineMg: 9_160, silverFineMg: 0 });
    expect(r.entry).toMatchObject({ kind: 'DEPOSIT', fineMg: 9_160, netMg: 10_000, purityPct: 91.6, balanceAfterFineMg: 9_160 }); expect(r.entry.voucherNo).toMatch(/-MA-/);
    expect(rawStock[`${A}|GOLD`]).toEqual({ net: 10_000, fine: 9_160 });
  });
  it('metal can be taken back in any purity: the fine weight is what is taken off the account', async () => {
    await deposit({ netMg: 20_000 });                                                                    // 18.320 g fine
    const r = await withdraw({ karat: 18, netMg: 12_213 });                                              // 12.213 g of 18K = 9.160 g fine
    expect(r.balance.goldFineMg).toBe(18_320 - 9_160); expect(r.entry).toMatchObject({ kind: 'WITHDRAW', fineMg: -9_160, purityPct: 75 });
    expect(rawCalls.at(-1)).toMatchObject({ netMg: -12_213, fineMg: -9_160 });
  });
  it('can never go below zero; a refused withdrawal changes nothing; the stock cannot go negative either', async () => {
    await deposit({ netMg: 10_000 });
    await expect(withdraw({ netMg: 12_000 })).rejects.toThrow('holds 9.160 g fine'); expect(accounts.docs[0].goldFineMg).toBe(9_160);
    rawStock[`${A}|GOLD`] = { net: 100, fine: 90 };                                                      // the branch no longer has the metal physically
    await expect(withdraw({ netMg: 5_000 })).rejects.toThrow('Not enough raw metal'); expect(accounts.docs[0].goldFineMg).toBe(9_160); expect(ledger.docs).toHaveLength(1);
  });
  it('silver is kept apart from gold; silver needs its purity; another branch\'s owner cannot use this branch', async () => {
    await expect(deposit({ metal: 'SILVER', karat: undefined })).rejects.toThrow('purityPct'); const r = await deposit({ metal: 'SILVER', karat: undefined, purityPct: 92.5, netMg: 100_000 });
    expect(r.balance).toEqual({ goldFineMg: 0, silverFineMg: 92_500 }); await expect(svc.deposit({ customerId: CUST, branchId: B, metal: 'GOLD', karat: 22, netMg: 1000 }, owner)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('without raw stock linkage only the account changes; an admin can correct (never below zero)', async () => {
    await deposit({ toRawStock: false }); expect(rawCalls).toHaveLength(0);
    expect((await svc.adjust({ customerId: CUST, branchId: A, metal: 'GOLD', fineMg: 1_000, reason: 'bill returned' }, admin)).goldFineMg).toBe(10_160);
    await expect(svc.adjust({ customerId: CUST, branchId: A, metal: 'GOLD', fineMg: -99_999, reason: 'too much' }, admin)).rejects.toThrow('does not hold'); expect(ledger.docs.at(-1)).toMatchObject({ kind: 'ADJUST', balanceAfterFineMg: 10_160 });
  });
});

describe('paying a bill with the account', () => {
  it('the bill\'s own gold rate gives the price of pure gold', () => {
    expect(impliedFineRate({ GOLD_22K: { ratePerGramPaise: 916_000 } })).toBe(1_000_000); expect(impliedFineRate({ GOLD_18K: { ratePerGramPaise: 750_000 } })).toBe(1_000_000);
    expect(impliedFineRate({ GOLD_24K: { ratePerGramPaise: 1_050_000 }, GOLD_22K: { ratePerGramPaise: 1 } })).toBe(1_050_000); expect(impliedFineRate({ SILVER: { ratePerGramPaise: 9_000 } })).toBeUndefined();
    expect(metalValue(5_000, 1_000_000)).toBe(5_000_000);
  });
  it('checks the balance, needs a customer and a gold rate, and values the metal at the bill\'s rate', async () => {
    await deposit({ netMg: 10_917 });                                                                    // 10.000 g fine (9,999.9 → rounded)
    const rates = { GOLD_22K: { ratePerGramPaise: 916_000 } };
    expect(await svc.checkUse(5_000, CUST, rates)).toEqual({ fineMg: 5_000, ratePerFineGramPaise: 1_000_000, valuePaise: 5_000_000 });
    expect(await svc.checkUse(0, undefined, rates)).toEqual({ fineMg: 0, ratePerFineGramPaise: 0, valuePaise: 0 });
    await expect(svc.checkUse(50_000, CUST, rates)).rejects.toThrow('holds only'); await expect(svc.checkUse(1, undefined, rates)).rejects.toThrow('Select the customer'); await expect(svc.checkUse(1, CUST, {})).rejects.toThrow('No gold rate');
  });
  it('finalizing takes the metal once with a statement line linked to the bill; it cannot be used twice', async () => {
    await deposit({ netMg: 10_917 });
    const take = (fine: number) => svc.redeem({ customerId: CUST, fineMg: fine, ratePerFineGramPaise: 1_000_000, valuePaise: fine * 1000, invoiceId: INV, invoiceNumber: 'RNC1-2627-000001', branchId: A, actorId: owner.id }, {} as any);
    await take(6_000); expect(accounts.docs[0].goldFineMg).toBeLessThan(4_100); expect(ledger.docs.at(-1)).toMatchObject({ kind: 'BILL_USE', fineMg: -6_000, ratePerFineGramPaise: 1_000_000, invoiceNumber: 'RNC1-2627-000001' });
    await expect(take(6_000)).rejects.toBeInstanceOf(BadRequestException); expect(ledger.docs.filter(l => l.kind === 'BILL_USE')).toHaveLength(1);
  });
  it('on the bill it reduces what is payable after tax; GST and making stay; too much is refused', () => {
    const lines = [{ name: 'Chain', sku: 'G1', metalValue: 7_000_000, making: 500_000 }], a = calculate({ lines }), b = calculate({ lines, metalAccountAdjustment: 3_000_000 });
    expect(b.gst).toBe(a.gst); expect(b.taxable).toBe(a.taxable); expect(b.metalAccount).toBe(3_000_000); expect(b.finalPayable).toBe(a.finalPayable - 3_000_000);
    const both = calculate({ lines, metalAccountAdjustment: 3_000_000, loyaltyAdjustment: 100_000 }); expect(both.finalPayable).toBe(a.finalPayable - 3_100_000);
    expect(() => calculate({ lines, metalAccountAdjustment: 99_000_000 })).toThrow('worth more than the payable'); expect(() => calculate({ lines, metalAccountAdjustment: a.subtotal, loyaltyAdjustment: 1 })).toThrow('Loyalty');
  });
  it('the invoice shows the metal taken from the account', () => {
    const lines = [{ name: 'Chain', sku: 'G1', metalValue: 7_000_000, making: 500_000, hsn: '7113', qty: 1 }];
    const view: any = { ...toCustomerInvoice(calculate({ lines, metalAccountAdjustment: 3_000_000 }), lines, { customer: 'A' }, { metalAccount: { fineMg: 3_000 } }), document: { number: 'X-1', type: 'SALE', status: 'FINAL', date: new Date() }, branch: { name: 'Main' }, customer: { name: 'A' } };
    expect(view).toMatchObject({ metalAccountAdjustment: 3_000_000, metalAccountFineMg: 3_000 }); expect(JSON.stringify(buildInvoiceDoc(view, { symbol: 'Rs.', font: 'Roboto' }))).toContain('Metal from your account (3.000 g fine gold)');
  });
});

describe('raw metal between branches', () => {
  it('moves out of one branch and into the other in one step, with a record; cannot send more than there is', async () => {
    rawStock[`${A}|GOLD`] = { net: 50_000, fine: 45_800 };
    const t = await svc.transferRaw({ fromBranchId: A, toBranchId: B, metal: 'GOLD', netMg: 20_000, fineMg: 18_320, note: 'for melting' }, owner);
    expect(t).toMatchObject({ metal: 'GOLD', netMg: 20_000, fineMg: 18_320 }); expect(t.transferNo).toMatch(/-RT-/);
    expect(rawStock[`${A}|GOLD`]).toEqual({ net: 30_000, fine: 27_480 }); expect(rawStock[`${B}|GOLD`]).toEqual({ net: 20_000, fine: 18_320 });
    await expect(svc.transferRaw({ fromBranchId: A, toBranchId: B, metal: 'GOLD', netMg: 40_000, fineMg: 30_000 }, owner)).rejects.toThrow('Not enough raw metal');
    expect(rawStock[`${B}|GOLD`].net).toBe(20_000); expect(transfers.docs).toHaveLength(1);                // the failed send left no trace
  });
  it('same branch, fine above net, or a branch that is not the sender\'s are refused', async () => {
    await expect(svc.transferRaw({ fromBranchId: A, toBranchId: A, metal: 'GOLD', netMg: 1, fineMg: 1 }, owner)).rejects.toThrow('two different'); await expect(svc.transferRaw({ fromBranchId: A, toBranchId: B, metal: 'GOLD', netMg: 10, fineMg: 20 }, owner)).rejects.toThrow('Fine weight');
    await expect(svc.transferRaw({ fromBranchId: B, toBranchId: A, metal: 'GOLD', netMg: 10, fineMg: 5 }, owner)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
