import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { AuthUser, buildOfflineSalePayload, LEGACY_TAXMODE_ERROR, stripTaxMode } from '@ajay/shared';
import { Fake } from './helpers/fake-collection';

/**
 * Regression: the till used to put `taxMode` on every offline bill, and the server refuses a bill that names one
 * (a device must not choose how a sale is taxed), so every offline sale failed to sync.
 */
let SyncService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ SyncService } = await import('../src/modules/sync/sync.service'));
});
const A = new Types.ObjectId().toHexString(), CUST = new Types.ObjectId().toHexString(), PROD = new Types.ObjectId().toHexString();
const staff: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Staff', role: 'STAFF', branchIds: [A] };
let ops: Fake, drafts: any[], svc: any;
beforeEach(() => {
  ops = new Fake(); drafts = [];
  const pos: any = {
    createDraft: async (dto: any) => { drafts.push(dto); return { _id: new Types.ObjectId(), totals: { finalPayable: 7_500_000 } }; },
    finalize: async () => ({ number: 'RNC1-2627-000001', negativeStock: false }),
  };
  const customers: any = { upsertByMobile: async () => ({ customer: { _id: new Types.ObjectId(CUST) } }) };
  const none: any = new Fake();
  svc = new SyncService(ops as any, none, none, none, none, none, pos, {} as any, customers, {} as any);
});

const till = (o: any = {}) => buildOfflineSalePayload({ branchId: A, customer: { _id: CUST, name: 'Anita', mobile: '9811111111' }, lines: [{ productId: PROD, qty: 1 }], payments: [{ mode: 'CASH', amountPaise: 7_500_000 }],
  payablePaise: 7_500_000, offlineAt: new Date().toISOString(), provisionalNo: 'T-0001', ...o });
const push = async (payload: any, clientUuid = randomUUID()) => (await svc.push(staff, { deviceId: 'device-1', ops: [{ clientUuid, type: 'SALE', payload }] })).results[0];

describe('the bill the till saves offline', () => {
  it('never names a tax mode, in any shape of bill', () => {
    const shapes = [till(), till({ customer: { name: 'New', mobile: '9822222222', isNew: true } }), till({ exchanges: [{ metal: 'GOLD', grossMg: 5000, lessMg: 0, purityPct: 91.6 }], discountPaise: 50_000, rateOverrides: { GOLD_22K: 690_000 }, allowDue: true })];
    for (const p of shapes) expect(Object.prototype.hasOwnProperty.call(p, 'taxMode')).toBe(false);
    expect(shapes[1]).toMatchObject({ customer: { name: 'New', mobile: '9822222222' } }); expect(shapes[1]).not.toHaveProperty('customerId');
    expect(shapes[2]).toMatchObject({ discountPaise: 50_000, rateOverrides: { GOLD_22K: 690_000 }, allowDue: true });
    expect(till()).not.toHaveProperty('discountPaise');                                          // empty extras are left out
  });
  it('is accepted by the server: it is priced with the branch\'s tax mode and applied', async () => {
    const r = await push(till());
    expect(r).toMatchObject({ status: 'APPLIED', invoiceNumber: 'RNC1-2627-000001' });
    expect(drafts[0].taxMode).toBeUndefined();                                                   // the server chooses from the branch
    const r2 = await push(till({ customer: { name: 'New', mobile: '9822222222', isNew: true } }));
    expect(r2.status).toBe('APPLIED');
  });
});

describe('bills saved by the older till', () => {
  it('are refused for naming a tax mode (the server rule stays)', async () => {
    const r = await push({ ...till(), taxMode: 'GST' });
    expect(r.status).toBe('FAILED'); expect(r.error).toMatch(LEGACY_TAXMODE_ERROR); expect(drafts).toHaveLength(0);
  });
  it('are repaired by dropping the field and re-sending with the same id: applied once, nothing lost', async () => {
    const id = randomUUID(), legacy: Record<string, any> = { ...till(), taxMode: 'NON_GST' };
    expect((await push(legacy, id)).status).toBe('FAILED');
    const fixed: Record<string, any> = stripTaxMode(legacy); expect(fixed).not.toHaveProperty('taxMode'); expect(fixed.lines).toEqual(legacy.lines); expect(fixed.provisionalNo).toBe('T-0001');
    const again = await push(fixed, id); expect(again).toMatchObject({ status: 'APPLIED' });
    const third = await push(fixed, id); expect(third.invoiceNumber).toBe(again.invoiceNumber); expect(drafts).toHaveLength(1);        // a repeat never double-applies
  });
  it('stripTaxMode leaves a clean payload untouched', () => { const p = till(); expect(stripTaxMode(p)).toBe(p); });
});
