import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { StaffDiscountLimit, buildQuote, staffDiscountAllowed, staffDiscountProblem } from '@ajay/shared';
import { CUST, PROD, REG, WITH_GST, billing, person } from './helpers/billing';

/** 10 g at Rs. 7,000 with Rs. 500/g making: Rs. 75,000, with GST Rs. 77,250. */
let b: Awaited<ReturnType<typeof billing>>;
beforeEach(async () => { b = await billing(); });
const staff = person('STAFF'), owner = person('OWNER');
const limit = (l: StaffDiscountLimit | undefined) => { b.setup.staffDiscount = l; };
const body = (extra: any = {}) => ({ branchId: REG, customerId: CUST, lines: [{ productId: PROD, qty: 1 }], ...extra });
const making = (makingValue: number) => ({ lines: [{ productId: PROD, qty: 1, makingType: 'PER_GRAM', makingValue }] });
const bill = async (extra: any, who = staff) => {
  await b.pos.quote(body(extra), who); const d = await b.pos.createDraft({ ...body(extra), clientUuid: randomUUID() }, who);
  return b.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, who);
};

describe('the limit itself', () => {
  it('percent, amount, both (the lower counts), none, zero', () => {
    expect(staffDiscountAllowed({ maxPct: 5 }, WITH_GST)).toBe(386_250); expect(staffDiscountAllowed({ maxPaise: 200_000 }, WITH_GST)).toBe(200_000);
    expect(staffDiscountAllowed({ maxPct: 5, maxPaise: 200_000 }, WITH_GST)).toBe(200_000); expect(staffDiscountAllowed({ maxPct: 1, maxPaise: 200_000 }, WITH_GST)).toBe(77_250);
    expect(staffDiscountAllowed({ maxPct: null, maxPaise: null }, WITH_GST)).toBeNull(); expect(staffDiscountAllowed(undefined, WITH_GST)).toBeNull(); expect(staffDiscountAllowed({ maxPct: 0 }, WITH_GST)).toBe(0);
    expect(staffDiscountProblem({ maxPct: 0 }, 100_000, 100_000)).toBeNull(); expect(staffDiscountProblem({ maxPct: 0 }, 100_000, 99_900)).toMatch(/Staff may take off nothing/);
  });
});

describe('on a bill', () => {
  it('without a limit staff can give any discount, as before', async () => { expect((await bill({ discountPaise: 4_000_000 })).status).toBe('FINAL'); });
  it('staff up to the limit, not a rupee more; the owner and the admin always', async () => {
    limit({ maxPaise: 200_000 });
    expect((await bill({ discountPaise: 200_000 })).totals.finalPayable).toBe(WITH_GST - 200_000);
    await expect(bill({ discountPaise: 200_100 })).rejects.toThrow('Staff may take off up to Rs. 2,000 on this bill');
    expect((await bill({ discountPaise: 4_000_000 }, owner)).status).toBe('FINAL'); expect((await bill({ discountPaise: 4_000_000 }, person('ADMIN'))).status).toBe('FINAL');
  });
  it('a lowered making charge counts as discount, a raised one makes no room for more', async () => {
    limit({ maxPaise: 200_000 });
    await expect(bill(making(0))).rejects.toThrow('below the full price');                                            // Rs. 5,000 making given away
    expect((await bill(making(35_000))).status).toBe('FINAL');                                                        // Rs. 1,500 less, with GST Rs. 1,545
    await expect(bill({ ...making(35_000), discountPaise: 50_000 })).rejects.toThrow('Rs. 2,045');
    await expect(bill({ ...making(80_000), discountPaise: 250_000 })).rejects.toThrow('Staff may take off');
    limit({ maxPct: 0 }); expect((await bill({})).status).toBe('FINAL'); expect((await bill(making(60_000))).status).toBe('FINAL');
  });
  it('a draft cannot be changed or finished past the limit either', async () => {
    const d = await b.pos.createDraft({ ...body({ discountPaise: 150_000 }), clientUuid: randomUUID() }, staff); limit({ maxPaise: 100_000 });
    await expect(b.pos.updateDraft(String(d._id), { discountPaise: 120_000 }, staff)).rejects.toThrow('Staff may take off');
    await expect(b.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, staff)).rejects.toThrow('Staff may take off');
    expect(b.sold()).toHaveLength(0);
  });
  it('the device without internet works out the same full price as the server', async () => {
    const products: any = { [PROD]: { ...b.setup.chain } }, saleRates = { GOLD_22K: { ratePerGramPaise: 700_000 } };
    for (const [taxMode, extra] of [['GST', {}], ['NON_GST', {}], ['GST', making(10_000)], ['NON_GST', { ...making(90_000), discountPaise: 123_400 }]] as const) {
      const here = buildQuote({ products, saleRates, exchangeRates: {}, taxMode, ...(body(extra) as any) }), there = await b.pos.quote(body({ ...extra, taxMode }), owner);
      expect([here.fullPrice, here.totals.grossTotal]).toEqual([there.fullPrice, there.totals.grossTotal]);
    }
  });
});
