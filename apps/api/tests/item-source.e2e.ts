import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { newRecordId } from '@ajay/shared';

// An item that is typed on a bill, and afterwards its source: vendor, combined stock or another branch — through the real API. And the vendor of a product.
let app: INestApplication, mongo: MongoMemoryReplSet;
let admin = '', ownerA = '', ownerB = '', staffA = '', branchA = '', branchB = '', cat = '', customer = '', vendor = '', chain = '';
const http = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (m: string) => (await http().post('/api/v1/auth/login').send({ mobile: m, password: 'Admin@12345' })).body.accessToken as string;
const post = (t: string, path: string, body: object, status = 201) => http().post(`/api/v1${path}`).set(auth(t)).send(body).expect(status).then(r => r.body);
const read = (t: string, path: string, status = 200) => http().get(`/api/v1${path}`).set(auth(t)).expect(status).then(r => r.body);
const typed = async () => {
  const productId = newRecordId();
  const d = await post(ownerA, '/pos/invoices', { branchId: branchA, customerId: customer, lines: [{ productId, qty: 1, makingType: 'FLAT', makingValue: 0, newItem: { name: 'Payal', metal: 'GOLD', karat: 22, grossMg: 5_000, netMg: 5_000 } }] });
  await post(ownerA, `/pos/invoices/${d._id}/finalize`, { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, 200);
  return productId;
};
const stockAtB = async () => (await read(ownerB, `/products/${chain}`)).availability.find((a: any) => a.branchId === branchB)?.qty ?? 0;

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: mongo.getUri('ajaytestsource'), JWT_ACCESS_SECRET: 'test-secret-test-secret', ADMIN_MOBILE: '9876543210', ADMIN_PASSWORD: 'Admin@12345', LOGIN_RATE_LIMIT: '1000' });
  const { AppModule } = await import('../src/app.module'); const { configureApp } = await import('../src/app.setup');
  app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication(); configureApp(app); await app.init();
  admin = await login('9876543210');
  branchA = (await post(admin, '/branches', { code: 'RNC1', name: 'Main', invoicePrefix: 'RNC1' }))._id; branchB = (await post(admin, '/branches', { code: 'RNC2', name: 'Second', invoicePrefix: 'RNC2' }))._id;
  const user = async (name: string, mobile: string, role: string, branch: string) => { await post(admin, '/users', { name, mobile, password: 'Admin@12345', role, branchIds: [branch] }); return login(mobile); };
  ownerA = await user('Owner A', '9123456781', 'OWNER', branchA); ownerB = await user('Owner B', '9123456782', 'OWNER', branchB); staffA = await user('Staff A', '9123456780', 'STAFF', branchA);
  await post(admin, '/rates', { metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 700_000, reason: 'opening rate' });
  cat = (await post(admin, '/categories', { name: 'Chains' }))._id;
  customer = (await post(ownerA, '/customers', { name: 'Anita', mobile: '9811111111' }))._id;
  vendor = (await post(ownerA, '/suppliers', { name: 'Bullion House', mobile: '9811111112' }))._id;
  chain = (await post(ownerB, '/products', { name: 'Chain', categoryId: cat, supplierId: vendor, metal: 'GOLD', karat: 22, grossMg: 5_000, makingType: 'FLAT', makingValue: 0, branchId: branchB, openingQty: 3 }))._id;
});
afterAll(async () => { await app?.close(); await mongo?.stop(); });

describe('the vendor of a product', () => {
  it('is shown to owners, not to staff; finds his products; can be taken off', async () => {
    expect((await read(ownerA, `/products/${chain}`)).vendor).toMatchObject({ name: 'Bullion House' });
    expect((await read(staffA, `/products/${chain}`)).vendor).toBeUndefined();
    expect((await read(ownerA, `/products?supplierId=${vendor}`)).items[0]).toMatchObject({ name: 'Chain', vendor: { name: 'Bullion House' } });
    await http().patch(`/api/v1/products/${chain}`).set(auth(ownerA)).send({ supplierId: null }).expect(200);
    expect((await read(ownerA, `/products?supplierId=${vendor}`)).total).toBe(0);
    await http().patch(`/api/v1/products/${chain}`).set(auth(ownerA)).send({ supplierId: newRecordId() }).expect(400);
  });
});

describe('where an item came from that was typed on a bill', () => {
  it('a vendor, with the purchase on his account and no new stock', async () => {
    const id = await typed(), path = `/products/${id}/source`;
    await read(staffA, path, 403); await read(ownerB, path, 404); await post(ownerA, `/products/${chain}/source`, { kind: 'VENDOR', supplierId: vendor }, 400);
    expect((await read(ownerA, path)).sale).toMatchObject({ branchId: branchA, qty: 1, invoiceNumber: expect.any(String) });
    expect((await read(ownerA, '/products?soldDirectly=true&noSource=true')).total).toBe(1);
    const r = await post(ownerA, path, { kind: 'VENDOR', supplierId: vendor, purchase: { unitCostPaise: 3_000_000, billDate: new Date().toISOString() }, requestId: 'src-1' });
    expect(r).toMatchObject({ origin: { kind: 'VENDOR', purchaseNo: expect.any(String) }, vendor: { name: 'Bullion House' } });
    expect((await post(ownerA, path, { kind: 'VENDOR', supplierId: vendor, requestId: 'src-1' }, 409)).code).toBe('ALREADY_SAVED');                    // the same entry id with other details
    expect((await read(ownerA, `/suppliers/${vendor}`)).balancePaise).toBe(3_000_000); expect((await read(ownerA, `/products/${id}`)).availability).toEqual([{ branchId: branchA, qty: 0 }]);
    expect((await read(ownerA, '/products?soldDirectly=true&noSource=true')).total).toBe(0);
    await post(ownerA, path, { kind: 'NONE' }, 400);                                                    // the purchase has to be cancelled first
  });
  it('the combined stock: pieces and weight leave the lot, and come back when it is changed', async () => {
    const lot = (await post(ownerA, '/bulk-stock', { branchId: branchA, metal: 'GOLD', karat: 22, categoryId: cat, pieces: 3, netMg: 15_000 }))._id, id = await typed(), left = async () => { const l = await read(ownerA, `/bulk-stock/${lot}`); return [l.remainingPieces, l.remainingNetMg]; };
    await post(ownerA, `/products/${id}/source`, { kind: 'BULK', lotId: lot }); expect(await left()).toEqual([2, 10_000]); expect((await read(ownerA, `/products/${id}`)).categoryId).toBe(cat);
    await post(ownerA, `/products/${id}/source`, { kind: 'NONE' }); expect(await left()).toEqual([3, 15_000]); expect((await read(ownerA, `/products/${id}`)).origin).toBeUndefined();
  });
  it('another branch: its owner confirms, then its stock goes down; only the admin can undo that', async () => {
    const id = await typed(), path = `/products/${id}/source`, r = await post(ownerA, path, { kind: 'BRANCH', fromBranchId: branchB, productId: chain });
    expect(r.origin.state).toBe('WAITING'); expect(await stockAtB()).toBe(3); expect((await read(ownerB, '/transfers?waiting=true')).total).toBe(1);
    await post(ownerA, `/transfers/${r.origin.transferId}/accept`, {}, 403); await post(ownerB, `/transfers/${r.origin.transferId}/accept`, {}, 200);
    expect(await stockAtB()).toBe(2); expect((await read(ownerA, path)).origin.state).toBe('CONFIRMED');
    await post(ownerA, path, { kind: 'NONE' }, 403); await post(admin, path, { kind: 'NONE' }); expect(await stockAtB()).toBe(3);
  });
});
