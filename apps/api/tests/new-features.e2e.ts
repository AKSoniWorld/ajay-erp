import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';

// HUID, loyalty points, day book & cash report, loans, karigar, SMS outbox, reminders — through the real API.
let app: INestApplication, mongo: MongoMemoryReplSet;
let admin = '', owner = '', staff = '';
let branchA = '', cat = '', sub = '', customer = '', chain = '', today = '';
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (m: string, p: string) => (await http().post('/api/v1/auth/login').send({ mobile: m, password: p })).body.accessToken as string;
const ist = (d = new Date()) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
const bill = async (lines: any[], extra: any = {}, user = owner) => {
  const d = await http().post('/api/v1/pos/invoices').set(auth(user)).send({ branchId: branchA, customerId: customer, lines, ...extra });
  return d;
};
const finalize = (id: string, payable: number, user = owner) => http().post(`/api/v1/pos/invoices/${id}/finalize`).set(auth(user)).send({ payments: [{ mode: 'CASH', amountPaise: payable }] });

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: mongo.getUri('ajaytest12'), JWT_ACCESS_SECRET: 'test-secret-test-secret', ADMIN_MOBILE: '9876543210', ADMIN_PASSWORD: 'Admin@12345', LOGIN_RATE_LIMIT: '1000' });
  const { AppModule } = await import('../src/app.module'); const { configureApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication(); configureApp(app); await app.init();
  today = ist();
  admin = await login('9876543210', 'Admin@12345');
  branchA = (await http().post('/api/v1/branches').set(auth(admin)).send({ code: 'RNC1', name: 'Main', invoicePrefix: 'RNC1' })).body._id;
  const mk = (n: string, m: string, r: string) => http().post('/api/v1/users').set(auth(admin)).send({ name: n, mobile: m, password: 'Pass@12345', role: r, branchIds: [branchA] });
  await mk('Owner', '9123456781', 'OWNER'); await mk('Staff', '9123456780', 'STAFF');
  owner = await login('9123456781', 'Pass@12345'); staff = await login('9123456780', 'Pass@12345');
  await http().post('/api/v1/rates').set(auth(admin)).send({ metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 700_000, reason: 'opening rate' });
  cat = (await http().post('/api/v1/categories').set(auth(admin)).send({ name: 'Chains' })).body._id;
  sub = (await http().post('/api/v1/subcategories').set(auth(admin)).send({ name: 'Plain', categoryId: cat })).body._id;
  customer = (await http().post('/api/v1/customers').set(auth(owner)).send({ name: 'Anita', mobile: '9811111111', dob: `1990-${today.slice(5)}` })).body._id;
  chain = (await http().post('/api/v1/products').set(auth(owner)).send({ name: 'Hallmarked chain', categoryId: cat, subcategoryId: sub, metal: 'GOLD', karat: 22, grossMg: 10_000, netMg: 10_000, makingType: 'FLAT', makingValue: 0, huidRequired: true })).body._id;
  await http().post('/api/v1/inventory/adjust').set(auth(owner)).send({ productId: chain, branchId: branchA, qty: 3, type: 'OPENING' }).expect(201);
});
afterAll(async () => { await app?.close(); await mongo?.stop(); });

describe('HUID and loyalty on a bill', () => {
  it('registers HUIDs (no more than pieces held), and billing needs one per piece', async () => {
    await http().post('/api/v1/huid').set(auth(staff)).send({ productId: chain, branchId: branchA, huids: ['AB12CD'] }).expect(403);
    await http().post('/api/v1/huid').set(auth(owner)).send({ productId: chain, branchId: branchA, huids: ['AB12CD', 'XY99ZZ', 'QQ11QQ', 'WW22WW'] }).expect(400);     // 3 pieces only
    await http().post('/api/v1/huid').set(auth(owner)).send({ productId: chain, branchId: branchA, huids: ['ab12cd', 'XY99ZZ'] }).expect(201);
    await http().post('/api/v1/huid').set(auth(owner)).send({ productId: chain, branchId: branchA, huids: ['AB12CD'] }).expect(409);
    await bill([{ productId: chain, qty: 1 }]).then(r => expect(r.status).toBe(400));                                      // HUID missing
  });
  it('a sale marks the HUID sold, prints it, and earns loyalty points', async () => {
    const d = await bill([{ productId: chain, qty: 1, huids: ['AB12CD'] }]); expect(d.status).toBe(201);
    expect(d.body.lines[0].huids).toEqual(['AB12CD']);
    await finalize(d.body._id, d.body.totals.finalPayable).then(r => expect(r.status).toBe(200));
    const h = (await http().get('/api/v1/huid/lookup/AB12CD').set(auth(owner)).expect(200)).body; expect(h).toMatchObject({ status: 'SOLD' }); expect(h.invoiceNumber).toBeTruthy();
    await bill([{ productId: chain, qty: 1, huids: ['AB12CD'] }]).then(r => expect(r.status).toBe(400));                  // cannot be sold twice
    const inv = (await http().get(`/api/v1/pos/invoices/${d.body._id}`).set(auth(owner)).expect(200)).body;
    expect(inv.loyaltyEarned).toBeGreaterThan(0);
    const pts = (await http().get(`/api/v1/customers/${customer}/loyalty`).set(auth(owner)).expect(200)).body; expect(pts.points).toBe(inv.loyaltyEarned);
  });
  it('points are used on the next bill after tax; they cannot be over-used', async () => {
    const pts = (await http().get(`/api/v1/customers/${customer}/loyalty`).set(auth(owner))).body.points;
    await bill([{ productId: chain, qty: 1, huids: ['XY99ZZ'] }], { loyaltyPoints: pts + 1 }).then(r => expect(r.status).toBe(400));
    const d = await bill([{ productId: chain, qty: 1, huids: ['XY99ZZ'] }], { loyaltyPoints: 100 }); expect(d.status).toBe(201);
    expect(d.body.totals.loyalty).toBe(10_000);                                                                              // 100 points × ₹1
    await finalize(d.body._id, d.body.totals.finalPayable).then(r => expect(r.status).toBe(200));
    const after = (await http().get(`/api/v1/customers/${customer}/loyalty`).set(auth(owner))).body; expect(after.points).toBe(pts - 100 + ((await http().get(`/api/v1/pos/invoices/${d.body._id}`).set(auth(owner))).body.loyaltyEarned ?? 0));   // 100 used, and the new bill earns its own points
    const st = (await http().get(`/api/v1/customers/${customer}/loyalty/statement`).set(auth(owner))).body; expect(st.items.map((e: any) => e.kind)).toContain('REDEEM');
  });
});

describe('day book and daily cash report', () => {
  it('shows the cash sales and expenses; the close records the difference', async () => {
    await http().post('/api/v1/daybook/entries').set(auth(owner)).send({ branchId: branchA, kind: 'EXPENSE', mode: 'CASH', amountPaise: 400_00, category: 'Tea' }).expect(201);
    const book = (await http().get(`/api/v1/daybook?branchId=${branchA}&from=${today}&to=${today}`).set(auth(owner)).expect(200)).body;
    expect(book.rows.some((r: any) => r.label === 'Sale')).toBe(true); expect(book.rows.some((r: any) => r.label.startsWith('Expense'))).toBe(true);
    const rep = (await http().get(`/api/v1/daybook/cash-report?branchId=${branchA}&day=${today}`).set(auth(owner)).expect(200)).body;
    expect(rep.expectedClosingPaise).toBe(rep.openingPaise + rep.cash.inPaise - rep.cash.outPaise);
    const closed = (await http().post('/api/v1/daybook/close').set(auth(owner)).send({ branchId: branchA, day: today, countedPaise: rep.expectedClosingPaise - 100 }).expect(201)).body;
    expect(closed.close.variancePaise).toBe(-100);
    await http().get(`/api/v1/daybook?branchId=${branchA}`).set(auth(staff)).expect(403);                                    // owners and admins only
  });
});

describe('loans', () => {
  it('lend against jewellery, collect, and release only when paid', async () => {
    const item = { description: 'Gold bangles', metal: 'GOLD', karat: 22, grossMg: 21_000, netMg: 20_000, valuePaise: 140_000_00 };
    await http().post('/api/v1/loans').set(auth(owner)).send({ customerId: customer, branchId: branchA, principalPaise: 120_000_00, ratePctPerMonth: 2, mode: 'UPI', items: [item] }).expect(400);   // more than 75%
    const l = (await http().post('/api/v1/loans').set(auth(owner)).send({ customerId: customer, branchId: branchA, principalPaise: 100_000_00, ratePctPerMonth: 2, mode: 'UPI', items: [item] }).expect(201)).body;
    await http().post(`/api/v1/loans/${l._id}/release`).set(auth(owner)).expect(400);
    const q = (await http().get(`/api/v1/loans/${l._id}/quote`).set(auth(owner)).expect(200)).body; expect(q.outstandingPaise).toBe(100_000_00);
    await http().post(`/api/v1/loans/${l._id}/pay`).set(auth(owner)).send({ interestPaise: q.interestDuePaise, principalPaise: 100_000_00, mode: 'CASH' }).expect(201);
    expect((await http().post(`/api/v1/loans/${l._id}/release`).set(auth(owner)).expect(201)).body.status).toBe('CLOSED');
    const book = (await http().get(`/api/v1/daybook?branchId=${branchA}&from=${today}&to=${today}`).set(auth(owner))).body;
    expect(book.rows.filter((r: any) => r.label.startsWith('Loan'))).toHaveLength(q.interestDuePaise > 0 ? 3 : 2);              // given, principal back (+ interest back, when any was due: none on the day it was lent)
  });
});

describe('karigar job work', () => {
  it('metal out, goods back, wastage fixed when closed', async () => {
    const k = (await http().post('/api/v1/karigars').set(auth(owner)).send({ name: 'Ramesh', mobile: '9822222222' }).expect(201)).body;
    const j = (await http().post('/api/v1/karigar-jobs').set(auth(owner)).send({ karigarId: k._id, branchId: branchA, description: '10 chains' }).expect(201)).body;
    await http().post(`/api/v1/karigar-jobs/${j._id}/issue`).set(auth(owner)).send({ metal: 'GOLD', karat: 22, netMg: 100_000 }).expect(201);
    await http().post(`/api/v1/karigar-jobs/${j._id}/receive`).set(auth(owner)).send({ metal: 'GOLD', karat: 22, netMg: 97_000, labourPaise: 4_850_00, categoryId: cat, pieces: 10 }).expect(201);
    const closed = (await http().post(`/api/v1/karigar-jobs/${j._id}/close`).set(auth(owner)).expect(201)).body;
    expect(closed.summary.GOLD.lostFineMg).toBe(91_600 - 88_852); expect(closed.status).toBe('CLOSED');
    const lots = (await http().get(`/api/v1/bulk-stock?branchId=${branchA}`).set(auth(owner))).body.items; expect(lots.some((l: any) => l.source?.kind === 'KARIGAR')).toBe(true);
    await http().get('/api/v1/karigars').set(auth(staff)).expect(403);
  });
});

describe('SMS and reminders', () => {
  it('with no gateway messages are queued, greetings are queued once, reminders list the birthday', async () => {
    const m = (await http().post('/api/v1/messages/send').set(auth(owner)).send({ customerId: customer, body: 'Your order is ready' }).expect(201)).body; expect(m.status).toBe('QUEUED');
    expect((await http().get('/api/v1/messages/status').set(auth(owner))).body.configured).toBe(false);
    const first = (await http().post('/api/v1/messages/greetings/run').set(auth(owner)).expect(200)).body, again = (await http().post('/api/v1/messages/greetings/run').set(auth(owner)).expect(200)).body;
    expect(first.birthdays).toBe(1); expect(again.birthdays).toBe(0);
    const r = (await http().get('/api/v1/reminders?days=3').set(auth(owner)).expect(200)).body; expect(r.items.some((i: any) => i.kind === 'BIRTHDAY')).toBe(true);
    const note = (await http().post('/api/v1/reminders').set(auth(staff)).send({ title: 'Call about order', dueDate: today }).expect(201)).body;
    await http().post(`/api/v1/reminders/${note._id}/done`).set(auth(staff)).expect(201);
    await http().put('/api/v1/messages/settings').set(auth(owner)).send({ enabled: { BIRTHDAY: false } }).expect(403);       // only the admin changes settings
    await http().put('/api/v1/messages/settings').set(auth(admin)).send({ enabled: { BIRTHDAY: false } }).expect(200);
  });
});
