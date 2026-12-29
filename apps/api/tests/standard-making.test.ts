import { beforeEach, describe, expect, it } from '@jest/globals';
import { Making, StandardMaking, buildQuote, makingInWords, withMaking } from '@ajay/shared';
import { randomUUID } from 'crypto';
import { CUST, PROD, REG, billing, person } from './helpers/billing';

/** 10 g of 22K at Rs. 7,000 per gram. */
let b: Awaited<ReturnType<typeof billing>>;
beforeEach(async () => { b = await billing(); });
const staff = person('STAFF'), owner = person('OWNER');
const standard = (s?: StandardMaking) => { b.setup.standardMaking = s; }, item = (x: any) => Object.assign(b.setup.chain, x);
const body = (extra: any = {}) => ({ branchId: REG, customerId: CUST, lines: [{ productId: PROD, qty: 1 }], ...extra });
const m = (makingType: Making['makingType'], makingValue: number): Making => ({ makingType, makingValue });
const making = async (who = staff) => (await b.pos.quote(body(), who)).totals.making;

describe('one making charge for all items', () => {
  it('counts for items without the tick "Custom making charge", for their own metal', async () => {
    standard({ GOLD: m('PER_GRAM', 60_000), SILVER: m('PERCENT', 1_000) });
    expect(await making()).toBe(500_000);                                     // an item from before: Rs. 500 per gram of its own
    item({ customMaking: false }); expect(await making()).toBe(600_000);
    item({ customMaking: true }); expect(await making()).toBe(500_000);
    item({ customMaking: false }); standard({ GOLD: m('PERCENT', 1_200) }); expect(await making()).toBe(840_000);
    standard({ GOLD: m('FLAT', 99_900) }); expect(await making()).toBe(99_900);
    standard({ SILVER: m('FLAT', 99_900) }); expect(await making()).toBe(0); standard(undefined); expect(await making()).toBe(0);      // none set for gold
  });

  it('a change counts at once, but a finished bill keeps the charge it was made with', async () => {
    item({ customMaking: false }); standard({ GOLD: m('PER_GRAM', 60_000) });
    const d = await b.pos.createDraft({ ...body(), clientUuid: randomUUID() }, staff), done = await b.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, staff);
    standard({ GOLD: m('PER_GRAM', 80_000) });
    expect(done.lines[0]).toMatchObject({ makingType: 'PER_GRAM', makingValue: 60_000, making: 600_000 }); expect(await making()).toBe(800_000);
  });

  it('is the full price for the staff discount limit', async () => {
    item({ customMaking: false, makingValue: 0 }); standard({ GOLD: m('PER_GRAM', 60_000) }); b.setup.staffDiscount = { maxPct: 0 };
    expect(await making()).toBe(600_000);
    await expect(b.pos.quote(body({ lines: [{ productId: PROD, qty: 1, makingType: 'PER_GRAM', makingValue: 50_000 }] }), staff)).rejects.toThrow('Staff may take off nothing');
  });

  it('is the same on a device without internet', async () => {
    item({ customMaking: false });
    for (const s of [m('PER_GRAM', 61_234), m('PERCENT', 1_275), m('FLAT', 123_456), null]) {
      const standardMaking = { GOLD: s }; standard(standardMaking);
      const here = buildQuote({ products: { [PROD]: { ...b.setup.chain } } as any, standardMaking, saleRates: { GOLD_22K: { ratePerGramPaise: 700_000 } }, exchangeRates: {}, taxMode: 'GST', ...(body() as any) }), there = await b.pos.quote(body(), owner);
      expect([here.fullPrice, here.totals.making, here.totals.finalPayable]).toEqual([there.fullPrice, there.totals.making, there.totals.finalPayable]);
    }
  });

  it('is said in plain words, and never changes the item itself', () => {
    expect([makingInWords(m('PER_GRAM', 60_050)), makingInWords(m('PERCENT', 1_250)), makingInWords(m('FLAT', 50_000)), makingInWords(null)]).toEqual(['₹600.5 per gram', '12.5% of the metal value', '₹500 per piece', 'not set']);
    const p = { metal: 'GOLD', customMaking: false, makingType: 'FLAT' as const, makingValue: 7 }; withMaking(p, { GOLD: m('PERCENT', 5) }); expect(p.makingValue).toBe(7);
  });
});
