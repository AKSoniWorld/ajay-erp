import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';

// Combined (bulk) stock lots, supplier purchases with a combined line, and the branch stock dashboard.
let app: INestApplication, mongo: MongoMemoryReplSet;
let admin = '', owner = '', staff = '', ownerB = '';
let branchA = '', branchB = '', cat = '', sub = '', supplier = '';
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (m: string, p: string) => (await http().post('/api/v1/auth/login').send({ mobile: m, password: p })).body.accessToken as string;
const lotBody = (extra: any = {}) => ({ branchId: branchA, metal: 'GOLD', karat: 22, categoryId: cat, pieces: 3, netMg: 11_000, ...extra });
const newChain = (net: number) => ({ name: `Chain ${net}`, categoryId: cat, subcategoryId: sub, metal: 'GOLD', karat: 22, grossMg: net, netMg: net, makingType: 'FLAT', makingValue: 0 });
const stockOf = async (t: string, branchId = branchA) => (await http().get(`/api/v1/inventory?branchId=${branchId}&limit=100`).set(auth(t)).expect(200)).body.items;
const getLot = async (id: string) => (await http().get(`/api/v1/bulk-stock/${id}`).set(auth(admin)).expect(200)).body;

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: mongo.getUri('ajaytest11'), JWT_ACCESS_SECRET: 'test-secret-test-secret', ADMIN_MOBILE: '9876543210', ADMIN_PASSWORD: 'Admin@12345', LOGIN_RATE_LIMIT: '1000' });
  const { AppModule } = await import('../src/app.module'); const { configureApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication(); configureApp(app); await app.init();
  admin = await login('9876543210', 'Admin@12345');
  branchA = (await http().post('/api/v1/branches').set(auth(admin)).send({ code: 'RNC1', name: 'Main', invoicePrefix: 'RNC1' })).body._id;
  branchB = (await http().post('/api/v1/branches').set(auth(admin)).send({ code: 'RNC2', name: 'Second', invoicePrefix: 'RNC2' })).body._id;
  const mk = (n: string, m: string, r: string, b: string) => http().post('/api/v1/users').set(auth(admin)).send({ name: n, mobile: m, password: 'Pass@12345', role: r, branchIds: [b] });
  await mk('Owner', '9123456781', 'OWNER', branchA); await mk('Staff', '9123456780', 'STAFF', branchA); await mk('OwnerB', '9123456782', 'OWNER', branchB);
  owner = await login('9123456781', 'Pass@12345'); staff = await login('9123456780', 'Pass@12345'); ownerB = await login('9123456782', 'Pass@12345');
  cat = (await http().post('/api/v1/categories').set(auth(admin)).send({ name: 'Chains' })).body._id;
  sub = (await http().post('/api/v1/subcategories').set(auth(admin)).send({ name: 'Plain', categoryId: cat })).body._id;
  supplier = (await http().post('/api/v1/suppliers').set(auth(owner)).send({ name: 'Gold Traders', mobile: '9111111111' })).body._id;
});
afterAll(async () => { await app?.close(); await mongo?.stop(); });

describe('combined lot → individual products', () => {
  let lot = '';
  it('owner enters 3 chains / 11 g as one lot; a cashier cannot; another branch cannot see it', async () => {
    await http().post('/api/v1/bulk-stock').set(auth(staff)).send(lotBody()).expect(403);
    const r = await http().post('/api/v1/bulk-stock').set(auth(owner)).send(lotBody({ requestId: 'req-lot-0001' })).expect(201);
    lot = r.body._id; expect(r.body).toMatchObject({ pieces: 3, netMg: 11_000, remainingPieces: 3, remainingNetMg: 11_000, purityPct: 91.6, status: 'OPEN' });
    const again = await http().post('/api/v1/bulk-stock').set(auth(owner)).send(lotBody({ requestId: 'req-lot-0001' })).expect(201); expect(again.body._id).toBe(lot);
    await http().get(`/api/v1/bulk-stock/${lot}`).set(auth(ownerB)).expect(404);
    await http().post('/api/v1/bulk-stock').set(auth(ownerB)).send(lotBody()).expect(403);          // branch A is not theirs
  });
  it('new products made from the lot are deducted once, stocked, and linked to it', async () => {
    const body = { opId: 'op-0000001', items: [{ newProduct: newChain(3_700), pieces: 2 }] };
    const r = await http().post(`/api/v1/bulk-stock/${lot}/convert`).set(auth(owner)).send(body).expect(201);
    expect(r.body.lot).toMatchObject({ remainingPieces: 1, remainingNetMg: 3_600 });
    const replay = await http().post(`/api/v1/bulk-stock/${lot}/convert`).set(auth(owner)).send(body).expect(201);     // retry / double click
    expect(replay.body.replayed).toBe(true);
    const l = await getLot(lot); expect(l).toMatchObject({ remainingPieces: 1, remainingNetMg: 3_600 });
    expect(l.history.filter((h: any) => h.type === 'CONVERT')).toHaveLength(1);
    const made = (await stockOf(admin)).find((s: any) => s.product.name === 'Chain 3700'); expect(made.qty).toBe(2);
  });
  it('cannot take more weight than is left; the lot and stock are unchanged', async () => {
    await http().post(`/api/v1/bulk-stock/${lot}/convert`).set(auth(owner)).send({ opId: 'op-0000002', items: [{ newProduct: newChain(3_700), pieces: 1 }] }).expect(400);
    expect(await getLot(lot)).toMatchObject({ remainingPieces: 1, remainingNetMg: 3_600 });
    expect((await stockOf(admin)).filter((s: any) => s.product.name === 'Chain 3700')[0].qty).toBe(2);
  });
  it('the last piece, then the leftover is written off with a reason', async () => {
    await http().post(`/api/v1/bulk-stock/${lot}/convert`).set(auth(owner)).send({ opId: 'op-0000003', items: [{ newProduct: newChain(3_550), pieces: 1 }] }).expect(201);
    expect(await getLot(lot)).toMatchObject({ remainingPieces: 0, remainingNetMg: 50, status: 'OPEN' });
    await http().post(`/api/v1/bulk-stock/${lot}/close`).set(auth(owner)).send({ reason: 'polish loss' }).expect(201);
    expect(await getLot(lot)).toMatchObject({ remainingNetMg: 0, status: 'CONSUMED' });
  });
  it('only an admin can undo; undo returns pieces to the lot and removes the stock — once', async () => {
    await http().post(`/api/v1/bulk-stock/${lot}/undo`).set(auth(owner)).send({ opId: 'op-0000001', reason: 'x y z' }).expect(403);
    await http().post(`/api/v1/bulk-stock/${lot}/undo`).set(auth(admin)).send({ opId: 'op-0000001', reason: 'wrong items' }).expect(201);
    expect(await getLot(lot)).toMatchObject({ remainingPieces: 2, remainingNetMg: 7_400, status: 'OPEN' });   // the 50 mg written off earlier stays written off
    await http().post(`/api/v1/bulk-stock/${lot}/undo`).set(auth(admin)).send({ opId: 'op-0000001', reason: 'again' }).expect(400);
  });
});

describe('supplier purchase with a combined line', () => {
  it('creates the lot and the supplier balance; cancel takes the lot back only if unused', async () => {
    const line = { qty: 1, unitCostPaise: 5_000_000, bulk: { metal: 'GOLD', karat: 22, categoryId: cat, pieces: 4, netMg: 20_000 } };
    const p = await http().post('/api/v1/purchases').set(auth(owner)).send({ supplierId: supplier, branchId: branchA, billDate: new Date().toISOString(), items: [line] }).expect(201);
    expect(p.body.items[0].lotNo).toBeTruthy(); const lotId = p.body.items[0].bulkLotId;
    expect((await http().get(`/api/v1/suppliers/${supplier}`).set(auth(owner))).body.balances.balancePaise).toBe(5_000_000);
    expect(await getLot(lotId)).toMatchObject({ pieces: 4, source: { kind: 'PURCHASE' } });
    await http().post(`/api/v1/bulk-stock/${lotId}/convert`).set(auth(owner)).send({ opId: 'op-0000009', items: [{ newProduct: newChain(4_000), pieces: 1 }] }).expect(201);
    await http().post(`/api/v1/purchases/${p.body._id}/cancel`).set(auth(admin)).send({ reason: 'wrong bill' }).expect(400);        // lot already used
    const q = await http().post('/api/v1/purchases').set(auth(owner)).send({ supplierId: supplier, branchId: branchA, billDate: new Date().toISOString(), items: [line] }).expect(201);
    await http().post(`/api/v1/purchases/${q.body._id}/cancel`).set(auth(admin)).send({ reason: 'wrong bill' }).expect(201);
    expect((await getLot(q.body.items[0].bulkLotId)).status).toBe('VOID');
  });
});

describe('branch stock dashboard', () => {
  it('shows 22K weight with itemised and combined apart; owners see only their branch, admins can compare', async () => {
    const o = (await http().get('/api/v1/inventory/summary').set(auth(owner)).expect(200)).body;
    expect(o.branches).toHaveLength(1); expect(o.branches[0].name).toBe('Main');
    expect(o.branches[0].kpis.gold22.netMg).toBe(o.branches[0].kpis.gold22.itemisedNetMg + o.branches[0].kpis.gold22.bulkNetMg);
    expect(o.branches[0].kpis.fineGoldMg).toBeGreaterThan(0);
    await http().get(`/api/v1/inventory/summary?branchId=${branchB}`).set(auth(owner)).expect(403);
    const b = (await http().get('/api/v1/inventory/summary').set(auth(ownerB)).expect(200)).body; expect(b.branches[0].kpis.total.pieces).toBe(0);
    const a = (await http().get('/api/v1/inventory/summary').set(auth(admin)).expect(200)).body; expect(a.branches).toHaveLength(2);
    const f = (await http().get('/api/v1/inventory/summary?karat=18').set(auth(admin)).expect(200)).body; expect(f.totals.kpis.gold22.netMg).toBe(0);
  });
});
