import 'reflect-metadata';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { AuthUser, newRecordId } from '@ajay/shared';
import { Shop, makeShop } from './helpers/shop';

/** A piece that was typed on a bill, and where it came from. Branch A has 10 chains (22K, 5 g) and a lot of 10 pieces, 50 g; vendor SUP. */
let s: Shop, A: string, B: string, ownerA: AuthUser, ownerB: AuthUser, src: any;
const oid = (x: any) => new Types.ObjectId(String(x));
const qty = (b: string, p = s.ids.PROD) => s.db.stock.docs.find(x => String(x.branchId) === b && String(x.productId) === p)?.qty ?? 0;
const product = (id: string) => s.db.products.docs.find(p => String(p._id) === id)!, lot = () => s.db.lots.docs[0], sup = () => s.db.suppliers.docs[0];
/** Sold with typed details, as finishing a bill does it. */
const typed = async (branchId: string, o: any = {}, n = 1) => {
  const id = newRecordId(), inv = (await s.db.invoices.create({ number: 'RNC1-2627-000007' }))._id;
  await s.services.products.addFromBill({ id, item: { name: 'Payal', metal: 'GOLD', karat: 22, grossMg: 5_000, netMg: 5_000, ...o }, qty: n, branchId, categoryId: s.ids.HIDDEN, invoiceId: String(inv), invoiceNumber: 'RNC1-2627-000007', huids: o.huids }, s.user.id, {});
  await s.services.inventory.move({ productId: id, branchId, type: 'SALE', qty: -n, refType: 'INVOICE', refId: String(inv), actorId: s.user.id }, {});
  return id;
};
beforeEach(async () => {
  s = await makeShop(); ({ A, B } = s.ids); src = s.services.itemSource;
  const who = (...branchIds: string[]): AuthUser => ({ id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds }); ownerA = who(A); ownerB = who(B);
});

describe('from a vendor', () => {
  it('the vendor is on the item; nothing else changes', async () => {
    const id = await typed(A), before = sup().balancePaise; expect((await src.get(id, ownerA)).sale).toMatchObject({ branchId: A, qty: 1, invoiceNumber: 'RNC1-2627-000007' });
    const r = await src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerA);
    expect(r).toMatchObject({ origin: { kind: 'VENDOR' }, vendor: { name: 'Bullion House' } }); expect(String(product(id).supplierId)).toBe(s.ids.SUP); expect(sup().balancePaise).toBe(before); expect(s.db.purchases.docs).toHaveLength(0);
  });
  it('with the purchase: the vendor\'s account grows, the stock does not', async () => {
    const id = await typed(A, {}, 2), cash = sup().balancePaise, gold = sup().goldFineMg;
    const r = await src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP, purchase: { unitCostPaise: 200_000, settleInFine: true, billNo: 'B-9', billDate: new Date('2026-12-20') } }, ownerA);
    expect(r.origin.purchaseNo).toMatch(/PU/); expect(sup().balancePaise - cash).toBe(400_000); expect(sup().goldFineMg - gold).toBe(9_160);          // 2 × 5 g × 91.6 %
    expect(qty(A, id)).toBe(0); expect(s.db.purchases.docs[0]).toMatchObject({ billNo: 'B-9', items: [{ qty: 2, alreadySold: true }] });
    await expect(src.set(id, { kind: 'NONE' }, ownerA)).rejects.toThrow('has to cancel it first');
    await s.services.purchases.cancel(String(s.db.purchases.docs[0]._id), { reason: 'typed twice' }, s.user);                                          // no stock to take back
    expect([sup().balancePaise, sup().goldFineMg, qty(A, id)]).toEqual([cash, gold, 0]);
    expect((await src.set(id, { kind: 'NONE' }, ownerA)).origin).toBeNull(); expect(product(id).supplierId).toBeNull();
  });
  it('sent twice after a lost answer: one purchase', async () => {
    const id = await typed(A), dto = { kind: 'VENDOR', supplierId: s.ids.SUP, purchase: { unitCostPaise: 100, billDate: new Date('2026-12-20') }, requestId: 'q1' };
    await src.set(id, dto, ownerA); await src.set(id, dto, ownerA); expect(s.db.purchases.docs).toHaveLength(1);
  });
  it('a switched-off vendor is refused, and nothing changes', async () => {
    const id = await typed(A); sup().active = false; await expect(src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerA)).rejects.toThrow('inactive'); expect(product(id).origin).toBeUndefined();
  });
});

describe('from the combined stock', () => {
  it('pieces and weight leave the lot, and the item takes over category and vendor', async () => {
    lot().source = { kind: 'PURCHASE', supplierId: s.ids.SUP }; const id = await typed(A, { netMg: 4_800 }, 2);
    const r = await src.set(id, { kind: 'BULK', lotId: s.ids.LOT }, ownerA);
    expect(r).toMatchObject({ origin: { kind: 'BULK', lotNo: 'BK-0' }, vendor: { name: 'Bullion House' } }); expect([lot().remainingPieces, lot().remainingNetMg]).toEqual([8, 40_400]);
    expect(String(product(id).categoryId)).toBe(s.ids.CAT); expect(s.db.lotMoves.docs.at(-1)).toMatchObject({ type: 'CONVERT', pieces: -2, netMg: -9_600, sku: product(id).sku }); expect(qty(A, id)).toBe(0);
    await expect(s.services.bulk.undoConvert(s.ids.LOT, { opId: s.db.lotMoves.docs.at(-1).opId, reason: 'mistake' }, s.user)).rejects.toThrow('typed on a bill');
  });
  it('changed to something else: the lot is whole again, and the vendor that came with it goes', async () => {
    lot().source = { kind: 'PURCHASE', supplierId: s.ids.SUP }; const id = await typed(A); await src.set(id, { kind: 'BULK', lotId: s.ids.LOT }, ownerA);
    await src.set(id, { kind: 'NONE' }, ownerA); expect([lot().remainingPieces, lot().remainingNetMg, lot().status]).toEqual([10, 50_000, 'OPEN']); expect(product(id).supplierId).toBeNull(); expect(product(id).origin).toBeUndefined();
    await src.set(id, { kind: 'BULK', lotId: s.ids.LOT }, ownerA); await src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerA); expect(lot().remainingPieces).toBe(10); expect(product(id).origin.kind).toBe('VENDOR');
  });
  it('the last piece closes the lot; more than is left, another metal or another branch is refused', async () => {
    Object.assign(lot(), { remainingPieces: 1, remainingNetMg: 5_000 }); const two = await typed(A, {}, 2); await expect(src.set(two, { kind: 'BULK', lotId: s.ids.LOT }, ownerA)).rejects.toThrow('more than is left');
    const k18 = await typed(A, { karat: 18 }); await expect(src.set(k18, { kind: 'BULK', lotId: s.ids.LOT }, ownerA)).rejects.toThrow('22K');
    const atB = await typed(B); await expect(src.set(atB, { kind: 'BULK', lotId: s.ids.LOT }, s.user)).rejects.toThrow('another branch');
    const one = await typed(A); await src.set(one, { kind: 'BULK', lotId: s.ids.LOT }, ownerA); expect(lot().status).toBe('CONSUMED'); await src.set(one, { kind: 'NONE' }, ownerA); expect([lot().status, lot().remainingPieces]).toEqual(['OPEN', 1]);
  });
});

describe('from another branch', () => {
  const ask = async (n = 1) => { const id = await typed(B, {}, n), r = await src.set(id, { kind: 'BRANCH', fromBranchId: A, productId: s.ids.PROD }, ownerB); return { id, t: String(r.origin.transferId), r }; };
  it('its stock goes down when its owner confirms, not before', async () => {
    const { id, t, r } = await ask(2); expect(r.origin).toMatchObject({ kind: 'BRANCH', state: 'WAITING', sku: 'G-1' }); expect(qty(A)).toBe(10);
    await expect(s.services.transfers.accept(t, {}, ownerB)).rejects.toThrow('Only the branch that is said to have given');
    expect((await s.services.transfers.list({ page: 1, limit: 9, waiting: 'true' }, ownerA)).total).toBe(1);
    await s.services.transfers.accept(t, {}, ownerA); expect([qty(A), qty(B), qty(B, id)]).toEqual([8, 0, 0]); expect(product(id).origin.state).toBe('CONFIRMED'); expect(String(product(id).categoryId)).toBe(s.ids.CAT);
    expect(s.db.stockMoves.docs.at(-1)).toMatchObject({ type: 'TRANSFER_OUT', qty: -2 }); expect(s.db.stockMoves.docs.at(-1).note).toContain('RNC1-2627-000007');
    await expect(s.services.transfers.accept(t, {}, ownerA)).rejects.toThrow('must be PENDING');
  });
  it('confirmed by mistake: only the admin can change it, and the piece goes back to its branch', async () => {
    const { id, t } = await ask(); await s.services.transfers.accept(t, {}, ownerA);
    await expect(src.set(id, { kind: 'NONE' }, ownerB)).rejects.toThrow('Only the admin'); expect(qty(A)).toBe(9);
    await src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, s.user); expect(qty(A)).toBe(10); expect(s.db.transfers.docs[0].status).toBe('CANCELLED');
  });
  it('not confirmed: nothing moved, the reason is on the item, and another source can be chosen', async () => {
    const { id, t } = await ask(); await s.services.transfers.reject(t, 'we never had it', ownerA);
    expect(product(id).origin).toMatchObject({ state: 'REJECTED', note: 'we never had it' }); expect(qty(A)).toBe(10); await src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerB); expect(product(id).origin.kind).toBe('VENDOR');
  });
  it('withdrawn on either page', async () => {
    const a = await ask(); await src.set(a.id, { kind: 'NONE' }, ownerB); expect(s.db.transfers.docs[0].status).toBe('CANCELLED'); await expect(s.services.transfers.accept(a.t, {}, ownerA)).rejects.toThrow('must be PENDING');
    const b = await ask(); await s.services.transfers.cancel(b.t, 'was ours', ownerB); expect(product(b.id).origin).toBeUndefined(); expect(qty(A)).toBe(10);
  });
  it('its HUID goes with the item that was sold: sold on that bill, and back in stock at the selling branch when it is returned', async () => {
    await s.db.huids.create({ huid: 'AA1111', productId: oid(s.ids.PROD), branchId: oid(A) }); s.db.products.docs[0].huidRequired = true;
    const { id, t } = await ask(); await expect(s.services.transfers.accept(t, {}, ownerA)).rejects.toThrow('choose which HUIDs'); expect(qty(A)).toBe(10);
    await s.services.transfers.accept(t, { huids: [{ productId: s.ids.PROD, huids: ['AA1111'] }] }, ownerA);
    const h = s.db.huids.docs[0]; expect(h).toMatchObject({ status: 'SOLD', invoiceNumber: 'RNC1-2627-000007' }); expect([String(h.productId), String(h.branchId)]).toEqual([id, B]);
    await s.services.huid.release(String(h.invoiceId), 'CN-1', s.user.id, {}); expect(h.status).toBe('IN_STOCK');
    await src.set(id, { kind: 'NONE' }, s.user); expect([String(h.productId), String(h.branchId), h.status, qty(A)]).toEqual([s.ids.PROD, A, 'IN_STOCK', 10]);
  });
  it('only noted when the item is not chosen; the wrong metal, the selling branch and too many are refused', async () => {
    const id = await typed(B); expect((await src.set(id, { kind: 'BRANCH', fromBranchId: A }, ownerB)).origin).toMatchObject({ state: 'NOTED' }); expect(s.db.transfers.docs).toHaveLength(0);
    await expect(src.set(id, { kind: 'BRANCH', fromBranchId: B }, ownerB)).rejects.toThrow('the branch that sold it');
    const k18 = await typed(B, { karat: 18 }); await expect(src.set(k18, { kind: 'BRANCH', fromBranchId: A, productId: s.ids.PROD }, ownerB)).rejects.toThrow('not the same metal');
    const many = await typed(B, {}, 11); await expect(src.set(many, { kind: 'BRANCH', fromBranchId: A, productId: s.ids.PROD }, ownerB)).rejects.toThrow('Not enough stock');
  });
});

describe('who and what', () => {
  it('only items that were typed on a bill, and only the branch that sold them', async () => {
    await expect(src.set(s.ids.PROD, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerA)).rejects.toThrow('typed on a bill');
    const id = await typed(A); await expect(src.get(id, ownerB)).rejects.toThrow('another branch'); await expect(src.set(id, { kind: 'VENDOR', supplierId: s.ids.SUP }, ownerB)).rejects.toThrow('another branch');
  });
  it('the form', async () => {
    const { ItemSourceDto } = await import('../src/modules/item-source/item-source.dto'), errors = async (v: any) => (await validate(plainToInstance(ItemSourceDto, v) as any, { whitelist: true, forbidNonWhitelisted: true })).length;
    const id = newRecordId(); expect(await errors({ kind: 'VENDOR', supplierId: id, purchase: { unitCostPaise: 1, billDate: '2026-12-20T00:00:00+05:30' } })).toBe(0); expect(await errors({ kind: 'NONE' })).toBe(0); expect(await errors({ kind: 'BRANCH', fromBranchId: id })).toBe(0);
    for (const bad of [{ kind: 'VENDOR' }, { kind: 'BULK' }, { kind: 'BRANCH' }, { kind: 'GIFT' }, { kind: 'VENDOR', supplierId: id, purchase: { unitCostPaise: -1, billDate: '2026-12-20' } }]) expect(await errors(bad)).toBeGreaterThan(0);
  });
});

describe('the vendor of a product', () => {
  const ring = (o: any = {}) => ({ name: 'Ring', categoryId: s.ids.CAT, metal: 'GOLD', karat: 22, grossMg: 4_000, ...o });
  it('optional when a product is added; must exist; can be changed and taken off', async () => {
    const p: any = await s.services.products.add(ring({ supplierId: s.ids.SUP }), s.user.id); expect(String(p.supplierId)).toBe(s.ids.SUP); expect((await s.services.products.add(ring(), s.user.id)).supplierId).toBeUndefined();
    await expect(s.services.products.add(ring({ supplierId: newRecordId() }), s.user.id)).rejects.toThrow('Unknown vendor');
    expect((await s.services.products.vendorsOf([p])).get(s.ids.SUP)).toMatchObject({ name: 'Bullion House' }); expect((await s.services.products.vendorsOf([{}])).size).toBe(0);
    const D = await import('../src/modules/catalog/dto/catalog.dto'), errors = async (C: any, v: any) => (await validate(plainToInstance(C, v) as any, { whitelist: true, forbidNonWhitelisted: true })).length;
    expect(await errors(D.NewProductDto, ring({ supplierId: s.ids.SUP }))).toBe(0); expect(await errors(D.UpdateProductDto, { supplierId: null })).toBe(0); expect(await errors(D.UpdateProductDto, { supplierId: 'x' })).toBe(1);
  });
  it('a purchase or a lot from a purchase fills it in when the product has none', async () => {
    const buy = (productId: string) => s.services.purchases.create({ supplierId: s.ids.SUP, branchId: A, billDate: new Date(), items: [{ productId, qty: 1, unitCostPaise: 100 }] }, s.user);
    await buy(s.ids.PROD); expect(String(product(s.ids.PROD).supplierId)).toBe(s.ids.SUP);
    const other = await s.db.suppliers.create({ name: 'Other' }); product(s.ids.PROD).supplierId = other._id; await buy(s.ids.PROD); expect(String(product(s.ids.PROD).supplierId)).toBe(String(other._id));
    lot().source = { kind: 'PURCHASE', supplierId: s.ids.SUP }; const r = await s.services.bulk.convert(s.ids.LOT, { opId: 'op-12345', items: [{ newProduct: ring(), pieces: 1 }] }, s.user); expect(String(product(String(r.items[0].productId)).supplierId)).toBe(s.ids.SUP);
  });
});
