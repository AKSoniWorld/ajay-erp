import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { computeHash } from '../src/modules/pos/pos.service';
import { CUST, PLAIN, PROD, REG, WITH_GST, billing, person } from './helpers/billing';

/** Bills made without internet that the server could not finish by itself, and what the owner can do with them. */
let b: Awaited<ReturnType<typeof billing>>;
beforeEach(async () => { b = await billing(); });
const staff = person('STAFF'), owner = person('OWNER'), at = new Date(Date.now() - 3 * 86_400_000).toISOString();
const sale = (paid: number, extra: any = {}) => ({ branchId: REG, customerId: CUST, lines: [{ productId: PROD, qty: 1 }], taxMode: 'GST', payments: [{ mode: 'UPI', amountPaise: paid }], clientTotals: { finalPayable: paid }, offlineAt: at, provisionalNo: 'OFF-1', ...extra });
const push = async (payload: any, who = staff) => { const op = { clientUuid: randomUUID(), type: 'SALE', payload }; return { op, r: (await b.sync.push(who, { deviceId: 'phone', ops: [op] })).results[0] }; };
const opId = () => String(b.ops.docs[b.ops.docs.length - 1]._id);

describe('finishing a held bill at the price the customer paid', () => {
  for (const [name, paid, extra] of [['less than the ERP says', 7_600_000, {}], ['more than the ERP says', 7_812_300, {}], ['more, on a bill with a discount', 7_700_000, { discountPaise: 100_000 }], ['much more than the discount', 7_800_000, { discountPaise: 100_000 }],
    ['without GST', 7_345_600, { taxMode: 'NON_GST' }], ['one rupee less', WITH_GST - 100, {}], ['one rupee more', WITH_GST + 100, {}]] as [string, number, any][])
    it(name, async () => {
      const { r, op } = await push(sale(paid, extra)); expect(r.status).toBe('NEEDS_REVIEW');
      b.rateRows.push({ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 800_000, at: new Date() });      // today's rate is different
      const done = await b.sync.finish(opId(), owner), inv = b.sold()[0];
      expect(done).toMatchObject({ status: 'APPLIED', invoiceNumber: inv.number }); expect(done.error).toBeUndefined();
      expect(inv.totals.finalPayable).toBe(paid); expect(inv.payments).toEqual([{ mode: 'UPI', amountPaise: paid }]); expect(inv.duePaise).toBe(0);
      expect(inv).toMatchObject({ offline: true, provisionalNo: 'OFF-1', held: { paidPaise: paid, by: owner.id } }); expect(inv.finalizedAt.toISOString()).toBe(at); expect(inv.lines[0].ratePerGramPaise).toBe(700_000);
      expect(inv.contentHash).toBe(computeHash(inv)); expect(inv.totals.taxable + inv.totals.gst).toBe(inv.totals.grossTotal);
      expect(b.stock.qty).toBe(4); expect((await b.sync.finish(opId(), owner)).invoiceNumber).toBe(inv.number); expect(b.stock.qty).toBe(4);        // pressing it again changes nothing
      expect((await b.sync.push(staff, { deviceId: 'phone', ops: [op] })).results[0]).toMatchObject({ status: 'APPLIED', invoiceNumber: inv.number });   // the phone hears about it
      expect(b.sold()).toHaveLength(1);
    });
  it('several pieces of one item', async () => {
    const paid = 3 * WITH_GST + 77_700, { r } = await push(sale(paid, { lines: [{ productId: PROD, qty: 3 }] })); expect(r.status).toBe('NEEDS_REVIEW');
    await b.sync.finish(opId(), owner); expect(b.sold()[0].totals.finalPayable).toBe(paid); expect(b.stock.qty).toBe(2);
  });
  it('an amount that cannot be right is refused, and the bill stays a draft', async () => {
    await push(sale(100, { exchanges: [], payments: [{ mode: 'UPI', amountPaise: 100 }] })); await b.sync.finish(opId(), owner); expect(b.sold()[0].totals.finalPayable).toBe(100);      // nearly everything as discount is still a bill
    await push(sale(7_000_000, { payments: [{ mode: 'UPI', amountPaise: 7_100_000 }] })); await expect(b.sync.finish(opId(), owner)).rejects.toThrow('exceed'); expect(b.sold()).toHaveLength(1);
  });
  it('a discount above the staff limit is held, not lost; the owner can finish it', async () => {
    b.setup.staffDiscount = { maxPaise: 100_000 }; const paid = WITH_GST - 300_000;
    const { r } = await push(sale(paid, { discountPaise: 300_000 })); expect(r).toMatchObject({ status: 'NEEDS_REVIEW' }); expect(r.error).toMatch(/Staff may take off up to Rs. 1,000/);
    await b.sync.finish(opId(), owner); expect(b.sold()[0].totals).toMatchObject({ finalPayable: paid, discountPaise: 300_000 });
    expect((await push(sale(WITH_GST - 100_000, { discountPaise: 100_000 }))).r.status).toBe('APPLIED');
  });
  it('only that branch\'s owner or an admin; the list shows customer, payment and both prices', async () => {
    await push(sale(7_600_000)); await expect(b.sync.finish(opId(), { ...owner, branchIds: [] })).rejects.toThrow('not found');
    const [row] = await b.sync.listOps(owner, { page: 1, limit: 20 }).then((l: any) => l.items);
    expect(row.sale).toMatchObject({ customer: { name: 'Anita' }, paidPaise: 7_600_000, payments: [{ mode: 'UPI' }], bill: { status: 'DRAFT', pricedPaise: WITH_GST, items: [{ name: 'Gold Chain', qty: 1 }] } });
  });
  it('a bill the owner has already finished by hand is only taken off the list', async () => {
    const { r } = await push(sale(7_600_000)); const inv = await b.pos.finalize(r.invoiceId, { payments: [{ mode: 'CASH', amountPaise: WITH_GST }] }, owner);
    expect(inv).toMatchObject({ offline: true, provisionalNo: 'OFF-1' }); expect((await b.sync.finish(opId(), owner)).invoiceNumber).toBe(inv.number); expect(b.sold()).toHaveLength(1);
  });
});

describe('financial year', () => {
  it('a bill of 31 March that arrives in April is numbered in its own year', async () => {
    const make = async (when: string, extra: any = {}) => { const d = await b.pos.createDraft({ branchId: REG, customerId: CUST, lines: [{ productId: PROD, qty: 1 }], clientUuid: randomUUID(), ...extra }, owner); const day = new Date(when);
      return (await b.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, owner, { finalizedAt: day })).number; };
    expect([await make('2027-03-31T10:00:00+05:30'), await make('2027-04-01T09:00:00+05:30'), await make('2027-03-31T23:59:00+05:30'), await make('2027-04-01T00:00:00+05:30')])
      .toEqual(['RNC1-2627-000001', 'RNC1-2728-000001', 'RNC1-2627-000002', 'RNC1-2728-000002']);
    expect(await make('2027-03-31T22:00:00+05:30', { taxMode: 'NON_GST' })).toBe('RNC1-BS-2627-000001'); void PLAIN;
  });
});
