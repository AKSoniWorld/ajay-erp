import { beforeEach, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { BillLine, calculate, priceReturn, suggestSettlement } from '@ajay/shared';
import { computeHash } from '../src/modules/pos/pos.service';
import { buildGstSummary, buildHsnSummary } from '../src/modules/books/books-calc';
import { buildInvoiceDoc } from '../src/modules/print/docs';
import { makeTill } from './helpers/till';

const oid = () => new Types.ObjectId().toHexString();
/** A bill as it is stored. */
const billOf = (lines: Omit<BillLine, 'productId'>[], o: any = {}) => {
  const ls = lines.map(l => ({ productId: oid(), stoneValue: 0, ...l })) as BillLine[];
  const totals = calculate({ lines: ls.map(l => ({ name: '', sku: '', metalValue: l.metalValue + (l.stoneValue ?? 0), making: l.making })), exchanges: o.exchanges, discountPaise: o.discountPaise, gstRatePct: o.gstRatePct, dairyAdjustment: o.dairy, dairyAvailable: o.dairy, goldAdjustment: o.gold, loyaltyAdjustment: o.loyalty });
  return { lines: ls, totals, loyaltyPoints: o.loyalty ? o.loyalty / 100 : 0, earnedPoints: o.earned };
};
const negKeys = ['jewellery', 'making', 'taxableBeforeDiscount', 'discountAppliedPaise', 'discountTaxablePaise', 'taxable', 'cgst', 'sgst', 'gst', 'grossTotal', 'goldExchange', 'silverExchange', 'subtotal', 'dairy', 'gold', 'loyalty', 'exactPayable', 'roundOff', 'finalPayable'];

describe('what a return comes to', () => {
  it('a whole plain bill gives back exactly what was charged', () => {
    const b = billOf([{ qty: 1, metalValue: 7_000_000, making: 500_000 }, { qty: 2, metalValue: 1_234_566, making: 100_002 }], { discountPaise: 123_400 }), r = priceReturn(b, []);
    for (const k of negKeys) expect([k, (r.totals as any)[k]]).toEqual([k, (b.totals as any)[k]]);
    expect(r.moneyPaise).toBe(b.totals.finalPayable); expect(r.last).toBe(true);
  });
  it('piece by piece adds up to the bill exactly, whatever was on it (4,000 random bills)', () => {
    let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    for (let n = 0; n < 4000; n++) {
      const lines = Array.from({ length: ri(1, 4) }, () => { const qty = ri(1, 3); return { qty, metalValue: ri(0, 5_000_000) * qty, stoneValue: rnd() < 0.3 ? ri(0, 900_000) * qty : 0, making: ri(0, 700_000) * qty }; });
      const gross = lines.reduce((t, l) => t + l.metalValue + l.stoneValue + l.making, 0); if (gross < 10_000) continue;
      const o: any = { gstRatePct: rnd() < 0.3 ? 0 : undefined, discountPaise: rnd() < 0.5 ? ri(0, Math.floor(gross * 0.3)) : 0, earned: ri(0, 900) };
      let room = Math.floor(gross * 0.6);
      if (rnd() < 0.4) { const v = ri(1, room); o.exchanges = [{ metal: rnd() < 0.7 ? 'GOLD' : 'SILVER', grossMg: v, lessMg: 0, purityPct: 100, ratePerGramPaise: 1000 }]; room -= v; }
      if (rnd() < 0.3 && room > 0) { o.dairy = ri(0, room); room -= o.dairy; } if (rnd() < 0.2 && room > 0) { o.gold = ri(0, room); room -= o.gold; } if (rnd() < 0.3 && room > 100) o.loyalty = ri(0, Math.floor(room / 100)) * 100;
      const b = billOf(lines, o), notes: any[] = [], left = b.lines.map(l => ({ id: String(l.productId), qty: l.qty }));
      while (left.some(x => x.qty > 0)) {
        const picks = left.filter(x => x.qty > 0).map(x => ({ productId: x.id, qty: ri(0, x.qty) })).filter(p => p.qty > 0); if (!picks.length) continue;
        const r = priceReturn(b, notes, picks); notes.push(r); for (const p of picks) left.find(x => x.id === p.productId)!.qty -= p.qty;
        const t = r.totals; expect(t.taxable + t.gst).toBe(t.grossTotal); expect(t.cgst + t.sgst).toBe(t.gst); expect(t.finalPayable % 100).toBe(0); expect(r.moneyPaise % 100).toBe(0); expect(r.moneyPaise).toBeGreaterThanOrEqual(0); expect(t.finalPayable).toBeGreaterThanOrEqual(0);
      }
      const all = (f: (r: any) => number) => notes.reduce((t, r) => t + f(r), 0);
      for (const k of negKeys) if (all(r => r.totals[k]) !== (b.totals as any)[k]) throw new Error(`${k}: ${all(r => r.totals[k])} instead of ${(b.totals as any)[k]}`);
      expect(all(r => r.pointsBack)).toBe(b.loyaltyPoints); expect(all(r => r.earnedBack)).toBe(b.earnedPoints); expect(all(r => r.pointsValuePaise)).toBe(b.totals.loyalty);
      expect(Math.abs(all(r => r.moneyPaise) + b.totals.loyalty - b.totals.grossTotal)).toBeLessThanOrEqual(100);         // the goods with tax, in whole rupees
    }
  });
  it('one item of two carries its own share of the discount', () => {
    const b = billOf([{ qty: 1, metalValue: 6_000_000, making: 0 }, { qty: 1, metalValue: 2_000_000, making: 0 }], { discountPaise: 412_000 }), r = priceReturn(b, [], [{ productId: String(b.lines[1].productId), qty: 1 }]);
    expect(b.totals.finalPayable).toBe(7_828_000); expect(r.moneyPaise).toBe(1_957_000);                 // ₹20,600 with tax, less a quarter of ₹4,120
  });
  it('says plainly what cannot be returned', () => {
    const b = billOf([{ name: 'Chain', qty: 3, metalValue: 3_000_000, making: 0, huids: ['AA1111', 'BB2222', 'CC3333'] }, { name: 'Ring', qty: 2, metalValue: 100_000, making: 0, huids: ['DD4444'] }]), [chain, ring] = b.lines.map(l => String(l.productId));
    const go = (picks: any[], before: any[] = []) => () => priceReturn(b, before, picks);
    expect(go([{ productId: chain, qty: 4 }])).toThrow('Chain: only 3 can still be returned'); expect(go([{ productId: chain, qty: 1 }])).toThrow('Chain: choose the HUID of the piece that came back');
    expect(go([{ productId: chain, qty: 1, huids: ['ZZ9999'] }])).toThrow('HUID ZZ9999 is not on this bill'); expect(go([{ productId: oid(), qty: 1 }])).toThrow('not on this bill'); expect(go([{ productId: chain, qty: 1 }, { productId: chain, qty: 1 }])).toThrow('listed twice');
    const one: any = go([{ productId: chain, qty: 1, huids: ['bb2222'] }])(); expect(one.lines[0]).toMatchObject({ qty: 1, metalValue: 1_000_000, huids: ['BB2222'] });
    expect(go([{ productId: chain, qty: 1, huids: ['BB2222'] }], [one])).toThrow('has been returned already'); expect((go([{ productId: chain, qty: 2 }], [one])() as any).lines[0].huids).toEqual(['AA1111', 'CC3333']);
    expect((go([{ productId: ring, qty: 1 }])() as any).lines[0].huids).toBeUndefined();                  // the piece without a HUID
    expect(() => priceReturn(b, [priceReturn(b, [])])).toThrow('Everything on this bill has been returned already');
  });
  it('proposes: due first, then the money that was paid, the rest as advance', () => {
    expect(suggestSettlement({ moneyPaise: 1000, billDuePaise: 300, customerDuePaise: 900, paidPaise: 500 })).toEqual({ duePaise: 300, refundPaise: 500, advancePaise: 200 });
    expect(suggestSettlement({ moneyPaise: 200, billDuePaise: 300, customerDuePaise: 300, paidPaise: 500 })).toEqual({ duePaise: 200, refundPaise: 0, advancePaise: 0 });
  });
});

describe('a return in the books', () => {
  let t: Awaited<ReturnType<typeof makeTill>>;
  beforeEach(async () => { t = await makeTill(); });
  const cash = (amountPaise: number, mode = 'CASH') => [{ mode, amountPaise }];

  it('takes one item back: stock, HUID, money, points, and leaves the rest of the bill alone', async () => {
    const bill = await t.sell([{ productId: t.ids.CHAIN, qty: 2, huids: ['AA1111', 'BB2222'] }, { productId: t.ids.RING, qty: 1 }]), q: any = await t.pos.returnQuote(String(bill._id), { lines: [{ productId: t.ids.CHAIN, qty: 1, huids: ['BB2222'] }] }, t.owner);
    expect(q.quote.suggested).toEqual({ duePaise: 0, refundPaise: q.quote.moneyPaise, advancePaise: 0 }); expect(t.qty(t.ids.CHAIN)).toBe(8);
    const cn: any = await t.pos.creditNote(String(bill._id), { reason: 'too short', lines: [{ productId: t.ids.CHAIN, qty: 1, huids: ['BB2222'] }], refunds: cash(q.quote.moneyPaise, 'BANK') }, t.owner);
    expect(cn).toMatchObject({ type: 'CREDIT_NOTE', returnNo: 1, settlement: { refundPaise: q.quote.moneyPaise, advancePaise: 0, duePaise: 0 } }); expect(cn.number).toMatch(/^RNC1-CN-.*000001$/); expect(cn.lines).toHaveLength(1); expect(cn.payments).toEqual([{ mode: 'BANK', amountPaise: -q.quote.moneyPaise }]);
    expect([t.qty(t.ids.CHAIN), t.qty(t.ids.RING)]).toEqual([9, 9]); expect(t.huid('BB2222').status).toBe('IN_STOCK'); expect(t.huid('AA1111').status).toBe('SOLD'); expect(computeHash(cn)).toBe(cn.contentHash);
    const after: any = await t.pos.returnQuote(String(bill._id), {}, t.owner); expect(after.items.map((i: any) => i.qtyLeft)).toEqual([1, 1]); expect(after.notes).toHaveLength(1); expect(after.quote.moneyPaise).toBe(bill.totals.finalPayable - q.quote.moneyPaise);
    await t.pos.creditNote(String(bill._id), { reason: 'the rest too', refunds: cash(after.quote.moneyPaise) }, t.owner);
    expect([t.qty(t.ids.CHAIN), t.qty(t.ids.RING)]).toEqual([10, 10]); expect(t.huid('AA1111').status).toBe('IN_STOCK'); expect(t.points()).toBe(0);
    await expect(t.pos.creditNote(String(bill._id), { reason: 'once more', refunds: [] }, t.owner)).rejects.toThrow('returned already'); expect((await t.pos.returnQuote(String(bill._id), {}, t.owner)).quote).toBeNull();
    const docs = t.invoices.docs, sum = (k: string) => docs.reduce((s, d) => s + d.totals[k], 0); for (const k of ['taxable', 'gst', 'cgst', 'sgst', 'finalPayable', 'jewellery', 'making']) expect([k, sum(k)]).toEqual([k, 0]);
    expect(buildGstSummary(docs, [], { gran: 'day', from: '', to: '' }).totals).toMatchObject({ taxablePaise: 0, outputPaise: 0 }); expect(buildHsnSummary(docs, { from: '', to: '' }).totals).toEqual({ qty: 0, taxablePaise: 0, taxPaise: 0 });
  });
  it('works for a bill with old gold, points, an advance and a due: the unpaid part first, the old gold stays, points come back', async () => {
    t.give({ advancePaise: 1_000_000, points: 500 });
    const bill = await t.sell([{ productId: t.ids.CHAIN, qty: 1 }], { exchanges: [{ metal: 'GOLD', grossMg: 5_000, lessMg: 0, purityPct: 91.6 }], advancePaise: 1_000_000, loyaltyPoints: 300, leaveDue: 700_000 });
    expect(t.account()).toMatchObject({ advancePaise: 0, duePaise: 700_000 }); const earned = bill.loyaltyEarned, had = t.points();
    const q: any = (await t.pos.returnQuote(String(bill._id), {}, t.owner)).quote; expect(q).toMatchObject({ billDuePaise: 700_000, pointsBack: 300, pointsValuePaise: 30_000 }); expect(q.moneyPaise + 30_000).toBeGreaterThan(bill.totals.finalPayable + bill.totals.goldExchange - 100);
    const paid = bill.payments.reduce((s: number, p: any) => s + p.amountPaise, 0); expect(q.suggested).toEqual({ duePaise: 700_000, refundPaise: paid, advancePaise: q.moneyPaise - 700_000 - paid });
    await expect(t.pos.creditNote(String(bill._id), { reason: 'defective', refunds: cash(q.moneyPaise) }, t.owner)).rejects.toThrow('still unpaid'); expect(t.qty(t.ids.CHAIN)).toBe(9);
    await expect(t.pos.creditNote(String(bill._id), { reason: 'defective', refunds: cash(1), duePaise: 700_000 }, t.owner)).rejects.toThrow('They must be');
    const cn: any = await t.pos.creditNote(String(bill._id), { reason: 'defective', refunds: cash(q.suggested.refundPaise), advancePaise: q.suggested.advancePaise, duePaise: 700_000 }, t.owner);
    expect(t.account()).toMatchObject({ duePaise: 0, advancePaise: q.suggested.advancePaise }); expect(t.points()).toBe(had + 300 - earned); expect(t.ledger.docs.slice(-2).map(l => [l.kind, l.delta, l.invoiceNumber])).toEqual([['RETURN_DUE', -700_000, cn.number], ['RETURN_ADVANCE', q.suggested.advancePaise, cn.number]]);
    const view: any = await t.pos.customerView(String(cn._id), t.owner), text = JSON.stringify(buildInvoiceDoc(view, { symbol: 'Rs.', font: 'x' }));
    expect(view.netPayable).toBe(-(q.moneyPaise + 30_000)); for (const w of ['CREDIT NOTE', 'VALUE RETURNED', 'Paid back', 'Kept as your advance', 'Taken off your due', 'Loyalty points returned (300)']) expect(text).toContain(w); expect(text).not.toContain('Old Gold');
  });
  it('lets the owner keep the whole value as advance for another item, but not take off more due than there is', async () => {
    const bill = await t.sell([{ productId: t.ids.RING, qty: 1 }]), m = bill.totals.finalPayable;
    await expect(t.pos.creditNote(String(bill._id), { reason: 'exchange', refunds: [], duePaise: m }, t.owner)).rejects.toThrow('owes only');
    await t.pos.creditNote(String(bill._id), { reason: 'exchange', refunds: [], advancePaise: m }, t.owner); expect(t.account().advancePaise).toBe(m);
  });
  it('a due that was paid since counts as money he paid', async () => {
    const bill = await t.sell([{ productId: t.ids.RING, qty: 1 }], { leaveDue: 100_000 }); t.account().duePaise = 0;
    expect((await t.pos.returnQuote(String(bill._id), {}, t.owner)).quote.suggested).toEqual({ duePaise: 0, refundPaise: bill.totals.finalPayable, advancePaise: 0 });
  });
  it('is saved once when the answer was lost, and refuses other details under the same id', async () => {
    const bill = await t.sell([{ productId: t.ids.CHAIN, qty: 2 }]), q: any = (await t.pos.returnQuote(String(bill._id), { lines: [{ productId: t.ids.CHAIN, qty: 1 }] }, t.owner)).quote, dto = { reason: 'one back', lines: [{ productId: t.ids.CHAIN, qty: 1 }], refunds: cash(q.moneyPaise), requestId: 'r-1' };
    const a: any = await t.pos.creditNote(String(bill._id), dto, t.owner), b: any = await t.pos.creditNote(String(bill._id), dto, t.owner); expect(b.number).toBe(a.number); expect(b.savedEarlierAt).toBeDefined(); expect(t.qty(t.ids.CHAIN)).toBe(9);
    await expect(t.pos.creditNote(String(bill._id), { ...dto, reason: 'another' }, t.owner)).rejects.toMatchObject({ response: { code: 'ALREADY_SAVED' } });
  });
  it('nothing changes when a later step fails', async () => {
    const bill = await t.sell([{ productId: t.ids.CHAIN, qty: 1, huids: ['AA1111'] }]); t.breakLoyalty();
    await expect(t.pos.creditNote(String(bill._id), { reason: 'x y z', refunds: cash(bill.totals.finalPayable) }, t.owner)).rejects.toThrow('stopped'); expect(t.qty(t.ids.CHAIN)).toBe(9); expect(t.huid('AA1111').status).toBe('SOLD'); expect(t.invoices.docs).toHaveLength(1);
  });
  it('a full credit note from before counts as everything returned', async () => {
    const bill = await t.sell([{ productId: t.ids.RING, qty: 1 }]); await t.invoices.create({ type: 'CREDIT_NOTE', status: 'FINAL', creditNoteOf: bill._id, lines: bill.lines, totals: bill.totals, payments: [], finalizedAt: new Date() });
    await expect(t.pos.creditNote(String(bill._id), { reason: 'again', refunds: [] }, t.owner)).rejects.toThrow('returned already');
  });
  it('drops the old one-credit-note-per-bill index once', async () => {
    const dropped: string[] = []; (t.invoices as any).collection = { indexes: async () => [{ name: '_id_', key: { _id: 1 } }, { name: 'creditNoteOf_1', key: { creditNoteOf: 1 }, unique: true }, { name: 'creditNoteOf_1_returnNo_1', key: { creditNoteOf: 1, returnNo: 1 }, unique: true }], dropIndex: async (n: string) => { dropped.push(n); } };
    await t.pos.onModuleInit(); expect(dropped).toEqual(['creditNoteOf_1']);
  });
});
