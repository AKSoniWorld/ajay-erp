import { beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { calculate } from '../src/engines/pricing.engine';
import { GoldService, mgFor, valueFor } from '../src/modules/gold/gold.service';

/** Minimal in-memory collection: enough Mongo semantics ($inc/$set, $gte/$lte/$ne filters, upsert) to test the gold rules without a database. */
class Fake {
  docs: any[] = [];
  private mk(d: any) { Object.defineProperty(d, 'toJSON', { value: () => ({ ...d }), enumerable: false }); return d; }
  private ok(d: any, f: Record<string, any>): boolean {
    return Object.entries(f).every(([k, v]) => {
      if (v && typeof v === 'object' && !(v instanceof Types.ObjectId)) {
        if ('$gte' in v && !(d[k] >= v.$gte)) return false;
        if ('$lte' in v && !(d[k] <= v.$lte)) return false;
        if ('$ne' in v && d[k] === v.$ne) return false;
        if ('$in' in v) return v.$in.map(String).includes(String(d[k]));
        if ('$exists' in v) return (d[k] !== undefined) === v.$exists;
        return true;
      }
      return String(d[k]) === String(v);
    });
  }
  private q(get: () => any) { const q: any = { session: () => q, lean: async () => get(), then: (res: any, rej: any) => Promise.resolve(get()).then(res, rej) }; return q; }
  async create(arr: any[]) { return arr.map(a => { const d = this.mk({ _id: new Types.ObjectId(), createdAt: new Date(), ...a }); this.docs.push(d); return d; }); }
  findById(id: any) { return this.q(() => this.docs.find(d => String(d._id) === String(id)) ?? null); }
  findOne(f: any) { return this.q(() => this.docs.find(d => this.ok(d, f)) ?? null); }
  private apply(d: any, u: any) {
    for (const [k, v] of Object.entries(u.$inc ?? {})) d[k] = (d[k] ?? 0) + (v as number);
    Object.assign(d, u.$set ?? {});
  }
  async findOneAndUpdate(f: any, u: any, o: any = {}) {
    let d = this.docs.find(x => this.ok(x, f));
    if (!d && o.upsert) { d = this.mk({ _id: f._id ?? new Types.ObjectId() }); this.docs.push(d); }
    if (!d) return null; this.apply(d, u); return d;
  }
  async updateOne(f: any, u: any) { const d = this.docs.find(x => this.ok(x, f)); if (d) this.apply(d, u); return {}; }
}

const A = new Types.ObjectId().toHexString(), CUST = new Types.ObjectId().toHexString(), SCHEME = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
const outsider: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Other', role: 'OWNER', branchIds: [new Types.ObjectId().toHexString()] };

let svc: GoldService, lots: Fake, ledger: Fake, rate22: number, rate18: number;
let scheme: { balancePaise: number; forfeitsBonus: boolean }, dairyCalls: any[], advanceCalls: any[];

beforeEach(() => {
  lots = new Fake(); ledger = new Fake(); rate22 = 1_000_000; rate18 = 800_000;   // ₹10,000/g and ₹8,000/g
  scheme = { balancePaise: 5_000_000, forfeitsBonus: false }; dairyCalls = []; advanceCalls = [];
  const rates: any = { latest: async (_m: string, _k: string, karat: number) => ({ _id: new Types.ObjectId(), ratePerGramPaise: karat === 22 ? rate22 : rate18, source: 'GLOBAL', at: new Date() }) };
  const branches: any = { findOne: async () => ({ invoicePrefix: 'RNC1', name: 'Main', address: '', gstin: '' }), assertAllExist: async () => undefined };
  const customers: any = { findOne: async () => ({ name: 'Anita', mobile: '9000000001' }), names: async () => new Map() };
  const dairy: any = {
    forGold: async () => ({ _id: new Types.ObjectId(SCHEME), schemeNo: 'RNC1-DY-2627-000001', customerId: new Types.ObjectId(CUST), branchId: new Types.ObjectId(A), ...scheme }),
    convertToGold: async (i: any) => { if (i.amountPaise > scheme.balancePaise) throw new BadRequestException('Amount exceeds the balance'); scheme.balancePaise -= i.amountPaise; dairyCalls.push(i); return { ledgerId: new Types.ObjectId(), forfeitedBonus: false, balanceAfter: scheme.balancePaise }; },
    reverseGoldConversion: async (i: any) => { scheme.balancePaise += i.amountPaise; dairyCalls.push({ reversed: true, ...i }); return { ledgerId: new Types.ObjectId() }; },
  };
  const accounts: any = { advanceToGold: async (...a: any[]) => { advanceCalls.push(['to', ...a]); }, advanceFromGold: async (...a: any[]) => { advanceCalls.push(['from', ...a]); } };
  const conn: any = { transaction: async (fn: any) => fn(undefined) };
  svc = new GoldService(lots as any, ledger as any, new Fake() as any, new Fake() as any, conn, rates, branches, customers, dairy, accounts);
});

const convert = (extra: any = {}) => svc.convertDairy({ schemeId: SCHEME, karat: 22, expectedRatePaise: 1_000_000, ...extra }, owner);
const lock = (extra: any = {}) => svc.lockAdvance({ customerId: CUST, branchId: A, amountPaise: 5_000_000, karat: 22, expectedRatePaise: 1_000_000, from: 'PAYMENT', mode: 'CASH', ...extra }, owner);

describe('gold maths', () => {
  it('₹50,000 at ₹10,000/g is 5 g; money never buys more gold than it paid for', () => {
    expect(mgFor(5_000_000, 1_000_000)).toBe(5000);
    expect(mgFor(5_000_999, 1_000_000)).toBe(5000);                       // rounded down
    expect(valueFor(5000, 1_000_000)).toBe(5_000_000);
  });
});

describe('dairy rate cut', () => {
  it('turns the dairy balance into gold and keeps the rate and grams as a permanent snapshot', async () => {
    const lot: any = await convert();
    expect(lot).toMatchObject({ type: 'DAIRY_CONVERSION', karat: 22, ratePerGramPaise: 1_000_000, amountPaise: 5_000_000, goldMg: 5000, remainingMg: 5000, status: 'ACTIVE' });
    expect(lot.entitlementNo).toMatch(/-GC-/);
    expect(scheme.balancePaise).toBe(0);                                          // dairy debited exactly once
    expect(dairyCalls[0]).toMatchObject({ amountPaise: 5_000_000, goldMg: 5000, karat: 22 });
    expect(ledger.docs).toHaveLength(1);
    expect(ledger.docs[0]).toMatchObject({ direction: 'CREDIT', kind: 'DAIRY_CONVERSION', goldMg: 5000, lockedRatePaise: 1_000_000, balanceAfterMg: 5000 });
  });
  it('supports 18K and a partial amount; a later rate rise does not touch the lot', async () => {
    const lot: any = await convert({ karat: 18, expectedRatePaise: 800_000, amountPaise: 2_000_000 });
    expect(lot).toMatchObject({ karat: 18, goldMg: 2500, amountPaise: 2_000_000 });   // ₹20,000 / ₹8,000 = 2.5 g
    expect(scheme.balancePaise).toBe(3_000_000);
    rate18 = 900_000;
    expect(lots.docs[0].ratePerGramPaise).toBe(800_000);
  });
  it('under-1-mg leftover stays in the scheme (no money lost)', async () => {
    scheme.balancePaise = 5_000_500;
    const lot: any = await convert();
    expect(lot.goldMg).toBe(5000);
    expect(scheme.balancePaise).toBe(500);
  });
  it('refuses when the rate moved after the owner saw it', async () => {
    rate22 = 1_010_000;
    await expect(convert()).rejects.toBeInstanceOf(ConflictException);
    expect(lots.docs).toHaveLength(0); expect(scheme.balancePaise).toBe(5_000_000);
  });
  it('cannot convert more than the balance, and the same click twice is one conversion', async () => {
    await expect(convert({ amountPaise: 9_000_000 })).rejects.toBeInstanceOf(BadRequestException);
    const a: any = await convert({ requestId: 'req-1' }), b: any = await convert({ requestId: 'req-1' });
    expect(String(a._id)).toBe(String(b._id)); expect(lots.docs).toHaveLength(1); expect(scheme.balancePaise).toBe(0);
    await expect(convert()).rejects.toBeInstanceOf(BadRequestException);               // balance already converted: nothing left
  });
  it('another branch\'s owner cannot convert it', async () => {
    await expect(svc.convertDairy({ schemeId: SCHEME, karat: 22, expectedRatePaise: 1_000_000 }, outsider)).rejects.toThrow('Not found');
  });
});

describe('gold rate-locked advance', () => {
  it('locks new money at today\'s rate', async () => {
    const lot: any = await lock();
    expect(lot).toMatchObject({ type: 'LOCKED_ADVANCE', goldMg: 5000, amountPaise: 5_000_000, ratePerGramPaise: 1_000_000, residuePaise: 0, source: { kind: 'PAYMENT', mode: 'CASH' } });
    expect(lot.entitlementNo).toMatch(/-GL-/); expect(advanceCalls).toHaveLength(0);
  });
  it('a payment too small to buy another mg: the rest goes to the ordinary advance, nothing is lost', async () => {
    const lot: any = await lock({ amountPaise: 5_000_700 });
    expect(lot).toMatchObject({ goldMg: 5000, amountPaise: 5_000_000, residuePaise: 700 });
    expect(advanceCalls[0].slice(0, 3)).toEqual(['from', CUST, 700]);
  });
  it('can convert part of the ordinary advance instead (debited through the existing advance account)', async () => {
    const lot: any = await lock({ from: 'ADVANCE_BALANCE', mode: undefined });
    expect(lot.source.kind).toBe('ADVANCE_BALANCE'); expect(advanceCalls[0].slice(0, 3)).toEqual(['to', CUST, 5_000_000]);
  });
  it('needs a payment mode when money is received; refuses a moved rate', async () => {
    await expect(lock({ mode: undefined })).rejects.toBeInstanceOf(BadRequestException);
    rate22 = 1_100_000; await expect(lock()).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('using gold on a jewellery invoice', () => {
  const billLines = [{ metal: 'GOLD', karat: 22, netMg: 10_000, qty: 1 }];
  const billRates = { GOLD_22K: { ratePerGramPaise: 1_100_000 }, GOLD_18K: { ratePerGramPaise: 880_000 } };   // rate rose 10% since the lock
  const redeem = (lot: any, mg: number, inv = 'INV-1') => svc.redeem({ entitlementId: String(lot._id), goldMg: mg, customerId: CUST, branchId: A, invoiceId: new Types.ObjectId().toHexString(),
    invoiceNumber: inv, invoiceRatePaise: 1_100_000, valuePaise: valueFor(mg, 1_100_000), actorId: owner.id }, undefined as any);

  it('the customer keeps the locked weight: 5 g is valued at the bill\'s rate, not the old rate', async () => {
    const lot: any = await lock();
    const r = await svc.checkUse([{ entitlementId: String(lot._id), goldMg: 5000 }], CUST, billRates, billLines);
    expect(r.items[0]).toMatchObject({ goldMg: 5000, lockedRatePaise: 1_000_000, invoiceRatePaise: 1_100_000, valuePaise: 5_500_000 });
    expect(r.total).toBe(5_500_000);
  });
  it('partial redemption keeps the rest; exhausted lots close; over-redemption is impossible', async () => {
    const lot: any = await lock();
    await redeem(lot, 2000);
    expect(lots.docs[0]).toMatchObject({ remainingMg: 3000, redeemedMg: 2000, status: 'ACTIVE' });
    await expect(redeem(lot, 3001)).rejects.toBeInstanceOf(BadRequestException);       // would take more than is left
    await redeem(lot, 3000);
    expect(lots.docs[0]).toMatchObject({ remainingMg: 0, status: 'EXHAUSTED' });
    await expect(redeem(lot, 1)).rejects.toBeInstanceOf(BadRequestException);          // already used up
    const inv = ledger.docs.filter(e => e.kind === 'INVOICE');
    expect(inv.map(e => e.balanceAfterMg)).toEqual([3000, 0]);
    expect(inv[0]).toMatchObject({ direction: 'DEBIT', lockedRatePaise: 1_000_000, invoiceRatePaise: 1_100_000, invoiceValuePaise: 2_200_000 });
  });
  it('checks: right customer, enough left, same purity gold on the bill, once per bill', async () => {
    const lot: any = await lock(), id = String(lot._id);
    await expect(svc.checkUse([{ entitlementId: id, goldMg: 5000 }], new Types.ObjectId().toHexString(), billRates, billLines)).rejects.toThrow('not found');
    await expect(svc.checkUse([{ entitlementId: id, goldMg: 5001 }], CUST, billRates, billLines)).rejects.toThrow('left');
    await expect(svc.checkUse([{ entitlementId: id, goldMg: 5000 }], CUST, billRates, [{ metal: 'GOLD', karat: 18, netMg: 10_000, qty: 1 }])).rejects.toThrow('22K gold on this bill');
    await expect(svc.checkUse([{ entitlementId: id, goldMg: 5000 }], CUST, billRates, [{ metal: 'GOLD', karat: 22, netMg: 3000, qty: 1 }])).rejects.toThrow('more than the 3.000 g');
    await expect(svc.checkUse([{ entitlementId: id, goldMg: 1000 }, { entitlementId: id, goldMg: 1000 }], CUST, billRates, billLines)).rejects.toThrow('once per bill');
    expect(await svc.checkUse([], CUST, billRates, billLines)).toEqual({ total: 0, items: [] });
  });
});

describe('reverse and adjust (admin)', () => {
  const admin: AuthUser = { ...owner, role: 'ADMIN', id: new Types.ObjectId().toHexString() };
  it('reversing an unused dairy conversion puts the money back into the scheme', async () => {
    const lot: any = await convert();
    await svc.reverse(String(lot._id), { reason: 'entered by mistake' }, admin);
    expect(lots.docs[0]).toMatchObject({ status: 'REVERSED', remainingMg: 0 }); expect(scheme.balancePaise).toBe(5_000_000);
    await expect(svc.reverse(String(lot._id), { reason: 'again' }, admin)).rejects.toBeInstanceOf(BadRequestException);   // cannot reverse twice
  });
  it('cannot reverse once any gold was used; a locked advance paid in needs the refund mode', async () => {
    const lot: any = await lock();
    await expect(svc.reverse(String(lot._id), { reason: 'oops' }, admin)).rejects.toThrow('refund mode');
    await svc.redeem({ entitlementId: String(lot._id), goldMg: 100, customerId: CUST, branchId: A, invoiceId: new Types.ObjectId().toHexString(), invoiceNumber: 'I', invoiceRatePaise: 1_000_000, valuePaise: 100_000, actorId: owner.id }, undefined as any);
    await expect(svc.reverse(String(lot._id), { reason: 'oops', refundMode: 'CASH' }, admin)).rejects.toThrow('unused');
  });
  it('adjust can only give back gold that was used, never create gold', async () => {
    const lot: any = await lock(), id = String(lot._id);
    await expect(svc.adjust(id, { type: 'CREDIT', goldMg: 1, reason: 'extra gold' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    await svc.adjust(id, { type: 'DEBIT', goldMg: 500, reason: 'wastage correction' }, admin);
    expect(lots.docs[0]).toMatchObject({ remainingMg: 4500, redeemedMg: 500 });
    await svc.adjust(id, { type: 'CREDIT', goldMg: 500, reason: 'reverted' }, admin);
    expect(lots.docs[0]).toMatchObject({ remainingMg: 5000, redeemedMg: 0 });
  });
});

describe('gold on the bill: other charges stay separate', () => {
  const lines = [{ name: 'Chain', sku: 'G1', metalValue: 11_000_000, making: 500_000 }];    // 10 g × ₹11,000 + ₹5,000 making
  it('gold only reduces what is payable; GST and making are worked out on the full jewellery value', () => {
    const without = calculate({ lines }), withGold = calculate({ lines, goldAdjustment: 5_500_000 });   // 5 g of locked gold at today's ₹11,000
    expect(withGold.taxable).toBe(without.taxable); expect(withGold.gst).toBe(without.gst); expect(withGold.making).toBe(500_000);
    expect(withGold.finalPayable).toBe(without.finalPayable - 5_500_000); expect(withGold.gold).toBe(5_500_000);
  });
  it('gold worth more than the bill is refused', () => {
    expect(() => calculate({ lines, goldAdjustment: 99_000_000 })).toThrow('more than the payable');
  });
});
