import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { buildOfflineSalePayload, finishOnce, HeldDraft } from '@ajay/shared';
import { billing, CUST, person, PROD, REG, WITH_GST } from './helpers/billing';

/**
 * Regression: when the connection dropped while a bill was being finished, the till asked the cashier to press Finish again and made a
 * second bill. Here the connection is cut at every step, before the server got the request and after it did the work.
 */
const staff = person('STAFF');
let b: Awaited<ReturnType<typeof billing>>, outbox: Map<string, any>, draft: HeldDraft | null, cut: { step: string; when: 'before' | 'after' | '502' } | null;
beforeEach(async () => { b = await billing(); outbox = new Map(); draft = null; cut = null; });

const bill = { branchId: REG, customerId: CUST, lines: [{ productId: PROD, qty: 1 }], taxMode: 'GST' as const }, payments = [{ mode: 'CASH' as const, amountPaise: WITH_GST }];
const saved = (offlineAt: string) => buildOfflineSalePayload({ ...bill, customer: { _id: CUST, name: 'Anita', mobile: '9811111111' }, payments, payablePaise: WITH_GST, offlineAt, provisionalNo: 'OFF-1' });
/** One request over a connection that may be cut. */
const net = async (step: string, work: () => Promise<any>) => {
  const c = cut?.step === step ? cut : null; if (c) cut = null;
  if (c?.when === 'before') throw new TypeError('Failed to fetch');
  try {
    const r = await work();
    if (c?.when === 'after') throw new TypeError('Failed to fetch'); if (c?.when === '502') throw Object.assign(new Error('Bad Gateway'), { status: 502 });
    return r;
  } catch (e: any) { throw e?.getStatus ? Object.assign(new Error(e.message), { status: e.getStatus() }) : e; }
};
const finish = () => finishOnce({
  draft, newId: randomUUID, onDraft: d => { draft = d; },
  create: clientUuid => net('create', () => b.pos.createDraft({ ...bill, clientUuid }, staff)),
  update: id => net('update', () => b.pos.updateDraft(id, { lines: bill.lines }, staff)),
  hold: async (uuid, at) => { outbox.set(uuid, saved(at)); },
  finalize: id => net('finalize', () => b.pos.finalize(id, { payments }, staff)),
  release: async uuid => { outbox.delete(uuid); },
});
/** What the device does by itself afterwards: sends the copies it still holds. */
const sendQueue = async () => { const out = []; for (const [clientUuid, payload] of outbox) out.push((await b.sync.push(staff, { deviceId: 'dev-1', ops: [{ clientUuid, type: 'SALE', payload }] })).results[0]); return out; };

describe('finishing a bill once', () => {
  it('a clear answer: one bill, and no copy left on the device', async () => {
    expect((await finish()).invoice.number).toMatch(/^RNC1-/); expect(b.sold()).toHaveLength(1); expect(outbox.size).toBe(0);
  });
  for (const when of ['before', 'after', '502'] as const) it(`finalize cut (${when}): the copy is sent later and there is still one bill`, async () => {
    cut = { step: 'finalize', when };
    const r = await finish(); expect(r.invoice).toBeNull(); expect(outbox.size).toBe(1); expect(b.sold()).toHaveLength(when === 'before' ? 0 : 1);
    const first = await sendQueue(), again = await sendQueue();
    expect(first[0].status).toBe('APPLIED'); expect(again[0].invoiceNumber).toBe(first[0].invoiceNumber);
    expect(b.sold()).toHaveLength(1); expect(b.stock.qty).toBe(4);
  });
  for (const when of ['before', 'after'] as const) it(`draft cut (${when}): nothing is sold, and the next try makes one bill`, async () => {
    cut = { step: 'create', when };
    await expect(finish()).rejects.toBeInstanceOf(TypeError); expect(b.sold()).toHaveLength(0); expect(outbox.size).toBe(0); expect(draft).toBeNull();
    expect((await finish()).invoice.number).toBeTruthy(); expect(b.sold()).toHaveLength(1);
  });
  it('page closed while the server was finishing: the copy that was kept first brings it in, once', async () => {
    const never = new Promise<never>(() => undefined);
    void finishOnce({ draft: null, newId: randomUUID, onDraft: () => undefined, create: u => b.pos.createDraft({ ...bill, clientUuid: u }, staff), update: () => never,
      hold: async (u, at) => { outbox.set(u, saved(at)); }, finalize: async id => { await b.pos.finalize(id, { payments }, staff); return never; }, release: () => never });
    await new Promise(r => setTimeout(r, 50));
    expect(b.sold()).toHaveLength(1); expect((await sendQueue())[0].status).toBe('APPLIED'); expect(b.sold()).toHaveLength(1);
  });
  it('a refusal is a clear answer: nothing is queued, and the same draft is used again', async () => {
    b.stock.qty = 0; await expect(finish()).rejects.toThrow(/Insufficient stock/); expect(outbox.size).toBe(0); expect(b.sold()).toHaveLength(0);
    b.stock.qty = 2; expect((await finish()).invoice.number).toBeTruthy(); expect(b.sold()).toHaveLength(1); expect(b.invoices.docs).toHaveLength(1);
  });
  it('a rate change after the bill does not send the copy to review', async () => {
    cut = { step: 'finalize', when: 'before' }; await finish(); await new Promise(r => setTimeout(r, 5));
    b.rateRows.push({ ...b.rateRows[0], ratePerGramPaise: 710_000, at: new Date() });
    expect((await sendQueue())[0].status).toBe('APPLIED'); expect(b.sold()[0].totals.finalPayable).toBe(WITH_GST);
  });
  it('a browser that cannot keep a copy still bills online', async () => {
    const r = await finishOnce({ draft: null, newId: randomUUID, onDraft: () => undefined, create: u => b.pos.createDraft({ ...bill, clientUuid: u }, staff), update: async () => undefined,
      hold: async () => { throw new Error('no storage'); }, finalize: id => b.pos.finalize(id, { payments }, staff), release: async () => { throw new Error('no storage'); } });
    expect(r.invoice.number).toBeTruthy(); expect(b.sold()).toHaveLength(1);
  });
});
