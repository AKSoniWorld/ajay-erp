import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import type { PosService as PosServiceT } from '../src/modules/pos/pos.service';
import { RatesService } from '../src/modules/rates/rates.service';

/**
 * Pricing path of the New Bill screen, with the database stubbed out:
 * branch rate → manual rate on the bill (permission + sanity check) → making charge → what is stored on each line.
 */
const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString(), ADMIN_ID = new Types.ObjectId().toHexString();
const chain = new Types.ObjectId().toHexString();
const product = { _id: chain, name: 'Gold Chain', sku: 'G-1', hsn: '7113', metal: 'GOLD', karat: 22, purityPct: 91.6, grossMg: 10_500, netMg: 10_000,
  makingType: 'PER_GRAM', makingValue: 50_000, stoneValuePaise: 0, active: true };

// rate rows: head office 22K = ₹7,000/g
const rateRows: any[] = [];
const rateModel: any = {
  findOne: (f: any) => { const rows = rateRows.filter(r => r.metal === f.metal && r.kind === f.kind && (f.karat === undefined || r.karat === f.karat)
    && (f.branchId === null ? !r.branchId : String(r.branchId) === String(f.branchId))).sort((a, b) => +b.at - +a.at);
    return { sort: () => ({ session: () => ({ lean: async () => rows[0] ?? null }) }) }; },
};
const user = (role: AuthUser['role'], branchIds = [A]): AuthUser => ({ id: new Types.ObjectId().toHexString(), name: role, role, branchIds });
let pos: PosServiceT, PosService: typeof PosServiceT;
beforeAll(async () => {            // the app config reads the environment when it is first imported
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ PosService } = await import('../src/modules/pos/pos.service'));
});
const quote = (u: AuthUser, extra: any = {}, branchId = A, line: any = {}) => pos.quote({ branchId, lines: [{ productId: chain, qty: 1, ...line }], taxMode: 'NON_GST', ...extra } as any, u);

beforeEach(() => {
  rateRows.length = 0;
  rateRows.push({ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 700_000, at: new Date('2026-01-01') });
  const rates = new RatesService(rateModel, { assertAllExist: async () => undefined } as any);
  const productsModel: any = { find: () => ({ session: () => ({ lean: async () => [product] }) }) };
  const branches: any = { assertAllExist: async () => undefined, findOne: async () => ({ gstRegistered: true }) };
  const dairy: any = { checkUse: async () => ({ total: 0, available: 0 }) }, accounts: any = { checkAdvance: async () => undefined };
  pos = new PosService({} as any, productsModel, {} as any, {} as any, rates, {} as any, branches, {} as any, {} as any, {} as any, dairy, accounts, {} as any, { checkUse: async () => ({ total: 0, items: [] }) } as any, { checkRedeem: async () => ({ points: 0, valuePaise: 0 }), previewEarn: async () => 0 } as any, { checkLines: async () => undefined } as any, { forBranch: async () => ({}) } as any, { attach: async () => undefined } as any, { checkUse: async () => ({ fineMg: 0, ratePerFineGramPaise: 0, valuePaise: 0 }) } as any);
});

describe('making charge on the bill', () => {
  it('uses the product\'s making charge by default and keeps the method on the line', async () => {
    const q = await quote(user('STAFF'));
    expect(q.lines[0]).toMatchObject({ makingType: 'PER_GRAM', makingValue: 50_000, making: 500_000, metalValue: 7_000_000 });   // 10 g × ₹500/g
    expect(q.totals.making).toBe(500_000);
  });
  it('lets the cashier choose per gram, fixed amount or percentage for this bill', async () => {
    expect((await quote(user('STAFF'), {}, A, { makingType: 'FLAT', makingValue: 123_400 })).lines[0]).toMatchObject({ makingType: 'FLAT', making: 123_400 });
    expect((await quote(user('STAFF'), {}, A, { makingType: 'PERCENT', makingValue: 1200 })).lines[0]).toMatchObject({ makingType: 'PERCENT', making: 840_000 });   // 12% of ₹70,000
    expect((await quote(user('STAFF'), {}, A, { makingType: 'PER_GRAM', makingValue: 20_000 })).totals.making).toBe(200_000);
  });
});

describe('rate applied on the bill', () => {
  it('stores the applied rate on the line and in the bill\'s rate snapshot', async () => {
    const q = await quote(user('STAFF'));
    expect(q.lines[0]).toMatchObject({ ratePerGramPaise: 700_000, rateSource: 'GLOBAL' });
    expect(q.rates.GOLD_22K).toMatchObject({ ratePerGramPaise: 700_000, source: 'GLOBAL' });
  });

  it('a branch override prices that branch only', async () => {
    rateRows.push({ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 712_000, branchId: new Types.ObjectId(A), at: new Date('2026-01-02') });
    expect((await quote(user('STAFF'))).lines[0]).toMatchObject({ ratePerGramPaise: 712_000, rateSource: 'BRANCH', metalValue: 7_120_000 });
    expect((await quote(user('ADMIN'), {}, B)).lines[0]).toMatchObject({ ratePerGramPaise: 700_000, rateSource: 'GLOBAL' });
  });

  it('an owner can edit the rate for one bill; the edited rate and the shop rate are both recorded', async () => {
    const q = await quote(user('OWNER'), { rateOverrides: { GOLD_22K: 690_000 } });
    expect(q.lines[0]).toMatchObject({ ratePerGramPaise: 690_000, rateSource: 'MANUAL', metalValue: 6_900_000 });
    expect(q.rates.GOLD_22K).toMatchObject({ ratePerGramPaise: 690_000, source: 'MANUAL', baseRatePerGramPaise: 700_000 });
    expect(q.rateOverrides).toEqual({ GOLD_22K: 690_000 });
    expect((await quote(user('OWNER'))).lines[0].ratePerGramPaise).toBe(700_000);          // the next bill is back on the shop rate
  });

  it('a cashier (STAFF) cannot edit the rate', async () => {
    await expect(quote(user('STAFF'), { rateOverrides: { GOLD_22K: 690_000 } })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(quote(user('STAFF'), { rateOverrides: {} })).resolves.toBeTruthy();       // an empty edit is not an edit
  });

  it('refuses a rate more than 25% away from the shop rate (typing slip)', async () => {
    await expect(quote(user('OWNER'), { rateOverrides: { GOLD_22K: 70_000 } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(quote(user('OWNER'), { rateOverrides: { GOLD_22K: 875_001 } })).rejects.toThrow('more than 25%');
    await expect(quote(user('OWNER'), { rateOverrides: { GOLD_22K: 875_000 } })).resolves.toBeTruthy();
  });

  it('later rate changes cannot touch a bill that already holds its own rate', async () => {
    const before = await quote(user('OWNER'), { rateOverrides: { GOLD_22K: 690_000 } });
    rateRows.push({ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 760_000, at: new Date('2026-02-01') });
    const again = await quote(user('OWNER'), { rateOverrides: before.rateOverrides });   // what finalize does with the draft's stored rate
    expect(again.lines[0].metalValue).toBe(before.lines[0].metalValue);
    expect(again.totals.finalPayable).toBe(before.totals.finalPayable);
  });
});
