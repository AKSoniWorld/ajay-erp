import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

/** Supplier purchase with a COMBINED LOT line: lot + supplier accounts in one transaction; cancel takes the lot back only if unused. */
const A = new Types.ObjectId().toHexString(), SUP = new Types.ObjectId().toHexString(), CHAINS = new Types.ObjectId().toHexString();
const user: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Admin', role: 'ADMIN', branchIds: [] };
let purchases: Fake, svc: any, calls: any, lotUsed: boolean;
let PurchasesService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ PurchasesService } = await import('../src/modules/suppliers/purchases.service'));
});
beforeEach(() => {
  purchases = new Fake(); const mkPurchase = purchases.create.bind(purchases); purchases.create = (arr: any[]) => mkPurchase(arr.map(a => ({ status: 'ACTIVE', ...a })));   // schema default
  calls = { lots: [], accounts: [], voids: [], stock: [] }; lotUsed = false;
  const bulk: any = {
    createLot: async (i: any, _u: any, _s: any, source: any) => { calls.lots.push({ i, source }); return { _id: new Types.ObjectId(), lotNo: 'RNC1-BK-2627-000001' }; },
    voidForPurchase: async (lotId: string) => { if (lotUsed) throw new BadRequestException('Cannot cancel: combined stock RNC1-BK-2627-000001 from this purchase has already been used.'); calls.voids.push(lotId); },
  };
  const suppliers: any = { findActive: async () => ({}), moveAccounts: async (...a: any[]) => calls.accounts.push(a), move: async () => undefined };
  const inventory: any = { move: async (i: any) => calls.stock.push(i) };
  const numbering: any = { next: async () => 'RNC1-PU-2627-000001' }, branches: any = { assertAllExist: async () => undefined };
  const products: any = { find: () => ({ lean: async () => [] }) };
  svc = new PurchasesService(purchases as any, products, fakeConn(purchases) as any, suppliers, inventory, numbering, branches, bulk);
});

const dto = (extra: any = {}) => ({ supplierId: SUP, branchId: A, billDate: new Date(), items: [{ qty: 1, unitCostPaise: 5_000_000, bulk: { metal: 'GOLD', karat: 22, categoryId: CHAINS, pieces: 3, netMg: 11_000 }, ...extra }] });

describe('purchase with a combined lot line', () => {
  it('creates the lot linked to the purchase, and puts the cost on the supplier account — no product stock-in', async () => {
    const p: any = await svc.create(dto(), user);
    expect(calls.lots[0].i).toMatchObject({ branchId: A, pieces: 3, netMg: 11_000, purityPct: 91.6 });
    expect(calls.lots[0].source).toEqual({ kind: 'PURCHASE', purchaseId: String(p._id), supplierId: SUP });
    expect(p.items[0]).toMatchObject({ qty: 1, amountPaise: 5_000_000, lotNo: 'RNC1-BK-2627-000001' }); expect(p.items[0].bulkLotId).toBeTruthy();
    expect(p.totalPaise).toBe(5_000_000); expect(calls.accounts[0][1]).toEqual({ cash: 5_000_000, gold: 0, silver: 0 }); expect(calls.stock).toHaveLength(0);
  });
  it('can settle the metal in fine weight: net × purity is owed in gold, cost is only the labour', async () => {
    const p: any = await svc.create(dto({ settleInFine: true, unitCostPaise: 200_000 }), user);
    expect(p.fineGoldMg).toBe(10_076); expect(calls.accounts[0][1]).toEqual({ cash: 200_000, gold: 10_076, silver: 0 });
  });
  it('a product and a lot together; a lot line cannot also name a product', async () => {
    await expect(svc.create(dto({ productId: new Types.ObjectId().toHexString() }), user)).rejects.toThrow('cannot also be a product');
  });
  it('cancelling takes the lot back with the purchase — unless the lot was already used', async () => {
    const p: any = await svc.create(dto(), user);
    await svc.cancel(String(p._id), { reason: 'wrong bill' }, user);
    expect(calls.voids).toHaveLength(1);
    const q: any = await svc.create(dto(), user); lotUsed = true;
    await expect(svc.cancel(String(q._id), { reason: 'wrong bill' }, user)).rejects.toThrow('already been used');
    expect(purchases.docs.find(d => String(d._id) === String(q._id)).status).not.toBe('CANCELLED');      // rolled back with the failure
  });
});
