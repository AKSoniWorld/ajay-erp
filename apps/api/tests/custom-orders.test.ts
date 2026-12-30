import { beforeEach, describe, expect, it } from '@jest/globals';
import { AuthUser, buildOfflineSalePayload, orderDays, orderItemProblem, orderPiece } from '@ajay/shared';
import { makeTill } from './helpers/till';

/** Custom orders from the counter to the bill. The real order, karigar, customer account and billing services run; only the database is stubbed. */
let t: Awaited<ReturnType<typeof makeTill>>, staff: AuthUser;
beforeEach(async () => { t = await makeTill(); staff = { ...t.owner, id: '65f000000000000000000009', name: 'Seema', role: 'STAFF' }; });

const RING = { name: 'Bridal ring', metal: 'GOLD' as const, karat: 22 as const, pieces: 1, weightMg: 10_000 }, DAY = '2099-01-10';
const take = (more: any = {}, user = t.owner) => t.orders.create({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, item: RING, estimatePaise: 8_000_000, deliveryDate: DAY, remark: 'size 14', ...more }, user);
const id = (o: any) => String(o._id);
const line = (o: any, mg = 10_250) => ({ productId: id(o), qty: 1, newItem: orderPiece(o.item, { netMg: mg }), makingType: 'FLAT' as const, makingValue: 100_000 });
const bill = (o: any, more: any = {}) => t.sell([line(o)], { taxMode: 'NON_GST', orderId: id(o), ...more });

describe('taking an order', () => {
  it('keeps what the customer wants, and the advance is an ordinary advance with its own receipt', async () => {
    const o = await take({ advance: { amountPaise: 2_000_000, mode: 'UPI' }, designs: ['/api/v1/uploads/0123456789abcdef0123456789abcdef.jpg'] }, staff);
    expect(o).toMatchObject({ status: 'NEW', orderNo: 'RNC1-CO-1', item: RING, estimatePaise: 8_000_000, deliveryDate: DAY, remark: 'size 14', advancePaise: 2_000_000, customer: { name: 'Anita', mobile: '9811111111' } });
    expect(t.account().advancePaise).toBe(2_000_000);
    expect(t.ledger.docs.at(-1)).toMatchObject({ kind: 'ADVANCE_RECEIPT', delta: 2_000_000, mode: 'UPI', note: 'Order RNC1-CO-1', receiptNo: o.advances[0].receiptNo });   // this line is what the day book reads
    expect(o.history.map((h: any) => [h.name, h.text])).toEqual([['Seema', 'Order taken']]);
  });
  it('sent twice after a lost answer it is one order and one advance', async () => {
    const same = { advance: { amountPaise: 100_000, mode: 'CASH' }, requestId: 'r1' }, a = await take(same), b = await take(same);
    expect(id(b)).toBe(id(a)); expect(t.books.orderRows.docs).toHaveLength(1); expect(t.account().advancePaise).toBe(100_000);
    await expect(take({ ...same, remark: 'other' })).rejects.toThrow('Already saved as RNC1-CO-1');
  });
  it('refuses what cannot be made or delivered, and other branches', async () => {
    await expect(take({ deliveryDate: '2020-01-01' })).rejects.toThrow('in the past');
    await expect(take({ deliveryDate: '2099-02-31' })).rejects.toThrow('Choose the delivery date');
    await expect(take({ item: { ...RING, karat: undefined } })).rejects.toThrow('karat');
    await expect(take({}, { ...staff, branchIds: ['65f000000000000000000001'] })).rejects.toThrow('Branch access denied');
    expect(t.books.orderRows.docs).toHaveLength(0);
  });
  it('sales staff take orders; only the owner or admin gives them to a karigar', async () => {
    await expect(take({ karigarId: t.ids.RAMESH }, staff)).rejects.toThrow('Only the owner or admin');
    const o = await take({ karigarId: t.ids.RAMESH });
    expect(o).toMatchObject({ status: 'WITH_KARIGAR', karigar: 'Ramesh', jobNo: 'RNC1-KJ-2' });
    expect(t.books.jobs.docs[0]).toMatchObject({ orderNo: 'RNC1-CO-1', dueDate: DAY, status: 'OPEN', description: 'RNC1-CO-1: Bridal ring, 22K gold, about 10.000 g' });
  });
  it('more advance can be added until the order is billed or cancelled', async () => {
    const o = await take({ advance: { amountPaise: 100_000, mode: 'CASH' } }), r = await t.orders.addAdvance(id(o), { amountPaise: 50_000, mode: 'UPI' }, staff);
    expect(r.advancePaise).toBe(150_000); expect(t.account().advancePaise).toBe(150_000);
    await t.orders.cancel(id(o), { reason: 'changed his mind' }, t.owner);
    await expect(t.orders.addAdvance(id(o), { amountPaise: 1, mode: 'UPI' }, staff)).rejects.toThrow('cancelled'); expect(t.account().advancePaise).toBe(150_000);
  });
  it('details can be corrected; the karigar’s job follows; empty fields are taken off', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), u = await t.orders.update(id(o), { item: { ...RING, name: 'Couple ring', pieces: 2 }, remark: '', estimatePaise: null, deliveryDate: '2099-01-20' }, staff);
    expect(u).toMatchObject({ item: { name: 'Couple ring', pieces: 2 }, deliveryDate: '2099-01-20' }); expect(u.remark).toBeUndefined(); expect(u.estimatePaise).toBeUndefined();
    expect(t.books.jobs.docs[0].description).toContain('Couple ring, 2 pieces');
    await expect(t.orders.update(id(o), { deliveryDate: '2020-01-01' }, staff)).rejects.toThrow('in the past');
  });
});

describe('the karigar', () => {
  it('gets metal through his job; the finished piece takes it off his account with his labour, and no stock is made of it', async () => {
    const o = await take(); await t.orders.assign(id(o), { karigarId: t.ids.RAMESH, dueDate: '2099-01-05' }, t.owner);
    const job = String(t.books.orderRows.docs[0].jobId); expect(t.books.jobs.docs[0].dueDate).toBe('2099-01-05');
    await t.karigar.issue(job, { metal: 'GOLD', karat: 22, netMg: 12_000 }, t.owner); expect(t.books.karigars.docs[0].fineGoldMg).toBe(10_992);
    const r = await t.orders.ready(id(o), { netMg: 10_250, grossMg: 10_400, labourPaise: 150_000 }, t.owner);
    expect(r).toMatchObject({ status: 'READY', done: { netMg: 10_250, grossMg: 10_400, fromKarigar: true, labourPaise: 150_000 } });
    expect(t.books.karigars.docs[0]).toMatchObject({ fineGoldMg: 10_992 - 9_389, cashPaise: 150_000 }); expect(t.books.jobs.docs[0]).toMatchObject({ status: 'OPEN', labourPaise: 150_000 });
    expect(t.books.lots).toHaveLength(0); expect(t.moves.docs).toHaveLength(0);
    expect((await t.orders.get(id(o), staff)).done.labourPaise).toBeUndefined();                // what the karigar earns is not for the counter
  });
  it('“closed too”: what is missing is the wastage', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), job = String(o.jobId); await t.karigar.issue(job, { metal: 'GOLD', karat: 22, netMg: 10_500 }, t.owner);
    await t.orders.ready(id(o), { netMg: 10_250, closeJob: true }, t.owner);
    expect(t.books.jobs.docs[0]).toMatchObject({ status: 'CLOSED', wastage: { GOLD: 9_618 - 9_389 } });
  });
  it('the job of an order cannot be finished past the order', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), job = String(o.jobId);
    await expect(t.karigar.receive(job, { metal: 'GOLD', karat: 22, netMg: 10_000, categoryId: id(o), pieces: 1 }, t.owner)).rejects.toThrow('press “Ready”');
    await expect(t.karigar.closeJob(job, t.owner)).rejects.toThrow('not back yet'); expect(t.books.jobs.docs[0].status).toBe('OPEN');
  });
  it('nor while the piece is with him again for a change: that would write it off as wastage and leave the order without a job', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), job = String(t.books.orderRows.docs[0].jobId); await t.karigar.issue(job, { metal: 'GOLD', karat: 22, netMg: 10_250 }, t.owner);
    await t.orders.ready(id(o), { netMg: 10_250 }, t.owner); await t.orders.rework(id(o), {}, t.owner);
    await expect(t.karigar.closeJob(job, t.owner)).rejects.toThrow('piece is not back yet'); await expect(t.karigar.receive(job, { metal: 'GOLD', karat: 22, netMg: 1_000, pieces: 1, categoryId: job }, t.owner)).rejects.toThrow('press “Ready”');
    expect(await t.orders.ready(id(o), { netMg: 10_200 }, t.owner)).toMatchObject({ status: 'READY' }); await t.karigar.closeJob(job, t.owner); expect(t.books.jobs.docs[0]).toMatchObject({ status: 'CLOSED' });
  });
  it('once the piece is back, other goods from what he still has can come into stock on the same job', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), job = String(t.books.orderRows.docs[0].jobId); await t.karigar.issue(job, { metal: 'GOLD', karat: 22, netMg: 20_000 }, t.owner);
    await t.orders.ready(id(o), { netMg: 10_250 }, t.owner); await t.karigar.receive(job, { metal: 'GOLD', karat: 22, netMg: 5_000, pieces: 1, categoryId: job }, t.owner);
    expect(t.books.lots).toMatchObject([{ netMg: 5_000, pieces: 1, source: { kind: 'KARIGAR' } }]);
  });
  it('another karigar only when the first has nothing of ours', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), first = String(o.jobId); await t.karigar.issue(first, { metal: 'GOLD', karat: 22, netMg: 5_000 }, t.owner);
    await expect(t.orders.assign(id(o), { karigarId: t.ids.SURESH }, t.owner)).rejects.toThrow('Ramesh still has metal');
    await t.karigar.returnMetal(first, { metal: 'GOLD', karat: 22, netMg: 5_000 }, t.owner);
    expect(await t.orders.assign(id(o), { karigarId: t.ids.SURESH }, t.owner)).toMatchObject({ status: 'WITH_KARIGAR', karigar: 'Suresh' });
    expect(t.books.jobs.docs.map((j: any) => j.status)).toEqual(['CLOSED', 'OPEN']);
    await expect(t.orders.assign(id(o), { karigarId: t.ids.SURESH }, t.owner)).rejects.toThrow('has this order already');
  });
  it('back for a change: weight and labour are taken back, and counted again when it is ready', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }), before = { ...t.books.karigars.docs[0] };
    await t.orders.ready(id(o), { netMg: 12_000, labourPaise: 99_900, closeJob: true }, t.owner);
    const back = await t.orders.rework(id(o), { note: 'too tight' }, t.owner);
    expect(back).toMatchObject({ status: 'WITH_KARIGAR' }); expect(back.done).toBeUndefined();
    expect(t.books.karigars.docs[0]).toMatchObject({ fineGoldMg: before.fineGoldMg, cashPaise: before.cashPaise });
    expect(t.books.jobs.docs).toHaveLength(2);                                                      // the first job was closed already: he gets a new one
    await t.orders.ready(id(o), { netMg: 10_000, labourPaise: 150_000 }, t.owner);
    expect(t.books.karigars.docs[0]).toMatchObject({ fineGoldMg: -9_160, cashPaise: 150_000 });    // he used his own gold: we owe it to him
  });
  it('given back and then cancelled: nothing of ours is left with him, so his job is closed', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }); await t.orders.ready(id(o), { netMg: 12_000, labourPaise: 99_900 }, t.owner); await t.orders.rework(id(o), {}, t.owner);
    expect((await t.orders.get(id(o), t.owner)).job).toMatchObject({ status: 'OPEN', openFineMg: 0 });
    await t.orders.cancel(id(o), { reason: 'too late' }, t.owner); expect(t.books.jobs.docs.map((j: any) => j.status)).toEqual(['CLOSED']); expect(t.books.karigars.docs[0]).toMatchObject({ fineGoldMg: 0, cashPaise: 0 });
  });
  it('without a karigar the piece can be ready too, but then there is no labour', async () => {
    const o = await take({}, staff); await expect(t.orders.ready(id(o), { netMg: 10_000, labourPaise: 5 }, staff)).rejects.toThrow('Labour');
    await expect(t.orders.ready(id(o), { netMg: 10_000, grossMg: 9_000 }, staff)).rejects.toThrow('gross weight');
    expect(await t.orders.ready(id(o), { netMg: 10_000 }, staff)).toMatchObject({ status: 'READY', done: { fromKarigar: false } });
    expect(await t.orders.rework(id(o), {}, staff)).toMatchObject({ status: 'NEW' });
  });
});

describe('the bill', () => {
  it('is a normal bill with the real weight and today’s rate; the advance is used and the order is closed', async () => {
    const o = await take({ advance: { amountPaise: 2_000_000, mode: 'CASH' }, karigarId: t.ids.RAMESH }); await t.orders.ready(id(o), { netMg: 10_250 }, t.owner);
    const b = await bill(o, { advancePaise: 2_000_000 });
    expect(b.totals.finalPayable).toBe(7_175_000 + 100_000); expect(b).toMatchObject({ status: 'FINAL', orderNo: o.orderNo, advancePaise: 2_000_000 });
    expect(t.account().advancePaise).toBe(0); expect(t.books.orderRows.docs[0]).toMatchObject({ status: 'BILLED', invoiceNumber: b.number });
    const p = t.books.products.docs.find((x: any) => String(x._id) === id(o))!;                    // counted in and out in one go, as every item that was not in the system
    expect(p).toMatchObject({ name: 'Bridal ring', soldDirectly: true, origin: { kind: 'ORDER', orderNo: o.orderNo, karigar: 'Ramesh' } }); expect(t.qty(id(o))).toBe(0);
    expect((await t.pos.customerView(String(b._id), t.owner)).document.orderNo).toBe(o.orderNo);
  });
  it('only once, only when ready, only for this customer and with the ordered item on it', async () => {
    const o = await take(); await expect(bill(o)).rejects.toThrow('“new” now');
    await t.orders.ready(id(o), { netMg: 10_250 }, t.owner);
    await expect(t.sell([{ productId: t.ids.CHAIN, qty: 1 }], { orderId: id(o) })).rejects.toThrow('is not on the bill');
    await expect(bill(o, { customerId: '65f000000000000000000003' })).rejects.toThrow('another customer');
    const draft = () => t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [line(o)], taxMode: 'NON_GST', orderId: id(o) }, t.owner), a = await draft(), b = await draft(), pay = [{ mode: 'CASH', amountPaise: a.totals.finalPayable }];
    await t.pos.finalize(String(a._id), { payments: pay }, t.owner);
    await expect(t.pos.finalize(String(b._id), { payments: pay }, t.owner)).rejects.toThrow('billed already');
    expect(t.invoices.docs.filter((x: any) => x.status === 'FINAL')).toHaveLength(1);
  });
  it('if the bill fails, the order stays ready', async () => {
    const o = await take({ advance: { amountPaise: 500_000, mode: 'CASH' } }); await t.orders.ready(id(o), { netMg: 10_250 }, t.owner); t.breakLoyalty();
    const d = await t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [line(o)], taxMode: 'NON_GST', orderId: id(o), advancePaise: 500_000 }, t.owner);
    await expect(t.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: 1 }] }, t.owner)).rejects.toThrow('must equal');
    expect(t.books.orderRows.docs[0].status).toBe('READY'); expect(t.account().advancePaise).toBe(500_000);
  });
  it('a draft can be taken off the order again', async () => {
    const o = await take(); await t.orders.ready(id(o), { netMg: 10_250 }, t.owner);
    const d = await t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [line(o)], taxMode: 'NON_GST', orderId: id(o) }, t.owner);
    const u = await t.pos.updateDraft(String(d._id), { orderId: null, lines: [{ productId: t.ids.CHAIN, qty: 1 }] }, t.owner);
    await t.pos.finalize(String(u._id), { payments: [{ mode: 'CASH', amountPaise: u.totals.finalPayable }] }, t.owner); expect(t.books.orderRows.docs[0].status).toBe('READY');
  });
  it('the copy that a till keeps while the bill is finished names the order', () => {
    const base = { branchId: 'b', customer: { _id: 'c', name: 'Anita' }, lines: [], taxMode: 'GST' as const, payments: [], payablePaise: 1, offlineAt: 'x', provisionalNo: 'P-1' };
    expect(buildOfflineSalePayload({ ...base, orderId: 'o1' })).toMatchObject({ orderId: 'o1' }); expect(buildOfflineSalePayload(base)).not.toHaveProperty('orderId');
  });
});

describe('cancelling', () => {
  it('the advance stays the customer’s; a job without metal is closed', async () => {
    const o = await take({ advance: { amountPaise: 700_000, mode: 'CASH' }, karigarId: t.ids.RAMESH });
    expect(await t.orders.cancel(id(o), { reason: 'wedding postponed' }, t.owner)).toMatchObject({ status: 'CANCELLED', cancelReason: 'wedding postponed' });
    expect(t.account().advancePaise).toBe(700_000); expect(t.books.jobs.docs[0].status).toBe('CLOSED');
    await expect(t.orders.cancel(id(o), { reason: 'again' }, t.owner)).rejects.toThrow('cancelled');
  });
  it('metal that is out stays on an ordinary job, which can be finished into stock', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }); await t.karigar.issue(String(o.jobId), { metal: 'GOLD', karat: 22, netMg: 5_000 }, t.owner);
    const c = await t.orders.cancel(id(o), { reason: 'no money' }, t.owner);
    expect(c.history.at(-1).text).toContain('stays open'); expect(t.books.jobs.docs[0].status).toBe('OPEN'); expect(t.books.jobs.docs[0].orderId).toBeUndefined();
    await t.karigar.returnMetal(String(o.jobId), { metal: 'GOLD', karat: 22, netMg: 5_000 }, t.owner); await t.karigar.closeJob(String(o.jobId), t.owner);
  });
  it('a finished piece goes into combined stock', async () => {
    const o = await take({ karigarId: t.ids.RAMESH }); await t.orders.ready(id(o), { netMg: 10_250, grossMg: 10_400 }, t.owner);
    await expect(t.orders.cancel(id(o), { reason: 'too late' }, t.owner)).rejects.toThrow('Choose the category');
    expect(await t.orders.cancel(id(o), { reason: 'too late', categoryId: t.ids.CHAIN }, t.owner)).toMatchObject({ status: 'CANCELLED', lotNo: 'BK-1' });
    expect(t.books.lots[0]).toMatchObject({ metal: 'GOLD', karat: 22, pieces: 1, netMg: 10_250, grossMg: 10_400, source: { kind: 'KARIGAR' } });
  });
});

describe('finding and printing', () => {
  it('lists the open orders with the customer and the numbers for the tabs, without the history', async () => {
    const a = await take(), b = await take(); await t.orders.cancel(id(b), { reason: 'double' }, t.owner);
    const l = await t.orders.list({ page: 1, limit: 20, status: 'OPEN' }, staff);
    expect(l.items.map((x: any) => x.orderNo)).toEqual([a.orderNo]); expect(l.items[0]).toMatchObject({ customer: { name: 'Anita', mobile: '9811111111' } }); expect(l.items[0].history).toBeUndefined();
    expect(l.counts).toEqual({ late: 0, NEW: 1, WITH_KARIGAR: 0, READY: 0, BILLED: 0, CANCELLED: 1 });
    expect((await t.orders.list({ page: 1, limit: 20, q: 'bridal' }, staff)).total).toBe(2);
    expect((await t.orders.list({ page: 1, limit: 20 }, { ...staff, branchIds: ['65f000000000000000000001'] })).total).toBe(0);
    await expect(t.orders.get(id(a), { ...staff, branchIds: [] })).rejects.toThrow('not found');
  });
  it('reminders: what has to be handed over soon', async () => {
    const o = await take(); expect(await t.orders.dueRows(undefined, '2099-01-01', 7)).toEqual([]);
    expect(await t.orders.dueRows(undefined, '2099-01-05', 7)).toMatchObject([{ orderId: id(o), dueDate: DAY, title: `Order ${o.orderNo}, Bridal ring: not given to a karigar yet` }]);
  });
  it('the customer’s slip shows estimate, advance and day; the karigar’s has no price and no customer', async () => {
    const o = await take({ advance: { amountPaise: 2_000_000, mode: 'UPI' } }), money = (p: number) => `Rs. ${p / 100}`, s = await t.orders.slip(id(o), staff, money);
    expect(s.slip).toMatchObject({ receiptNo: o.orderNo, numberLabel: 'Order no', amountPaise: 2_000_000 }); expect(s.customer).toEqual({ name: 'Anita', mobile: '9811111111' });
    expect(s.slip.rows).toEqual([['To be made', 'Bridal ring'], ['Metal', '22K gold'], ['Estimated weight', '10.000 g'], ['Delivery date', '10/01/2099'], ['Estimated cost', 'Rs. 80000'], [`Advance ${o.advances[0].receiptNo}`, 'Rs. 20000, UPI'], ['Left to pay (estimate)', 'Rs. 60000'], ['Remark', 'size 14']]);
    await expect(t.orders.karigarSlip(id(o), t.owner)).rejects.toThrow('Give the order');
    await t.orders.assign(id(o), { karigarId: t.ids.RAMESH, dueDate: '2099-01-05' }, t.owner); const k = await t.orders.karigarSlip(id(o), t.owner);
    expect(k.customer).toEqual({ name: 'Ramesh' }); expect(JSON.stringify(k)).not.toMatch(/Anita|9811111111|80000|20000|cost|advance/i); expect(k.slip.rows.map((r: string[]) => r.join(': '))).toContain('To be brought by: 05/01/2099');
    await expect(t.orders.karigarSlip(id(o), staff)).rejects.toThrow('Only the owner');
  });
  it('small rules shared with the web panel', () => {
    expect([orderDays('2026-12-29', '2026-12-29'), orderDays('2026-12-30', '2026-12-29'), orderDays('2027-01-03', '2026-12-29'), orderDays('2026-12-28', '2026-12-29'), orderDays('2026-12-20', '2026-12-29')]).toEqual(['today', 'tomorrow', 'in 5 days', '1 day late', '9 days late']);
    expect(orderItemProblem({ name: 'Payal', metal: 'SILVER', pieces: 2 })).toMatch('purity'); expect(orderItemProblem({ name: 'Payal', metal: 'SILVER', purityPct: 92.5, pieces: 0 })).toMatch('Pieces'); expect(orderItemProblem(RING)).toBeNull();
    expect(orderPiece({ name: ' Payal ', metal: 'SILVER', purityPct: 92.5, pieces: 2 }, { netMg: 50_001, grossMg: 51_000 })).toEqual({ name: 'Payal', metal: 'SILVER', purityPct: 92.5, grossMg: 25_500, netMg: 25_000 });
  });
});
