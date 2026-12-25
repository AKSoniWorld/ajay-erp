import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import type { BulkService as BulkServiceT } from '../src/modules/bulk/bulk.service';
import { Fake, fakeConn } from './helpers/fake-collection';

const A = new Types.ObjectId().toHexString(), CHAINS = new Types.ObjectId().toHexString(), RINGS = new Types.ObjectId().toHexString(), SUB = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
const admin: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Admin', role: 'ADMIN', branchIds: [] };
const outsider: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Other', role: 'OWNER', branchIds: [new Types.ObjectId().toHexString()] };

let lots: Fake, moves: Fake, products: Fake, cats: Fake, stock: Fake, svc: BulkServiceT, seq: number;
let BulkService: typeof BulkServiceT, lotPurity: (i: any) => number;
beforeAll(async () => {            // the app config reads the environment when first imported
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ BulkService, lotPurity } = await import('../src/modules/bulk/bulk.service'));
});

/** Stands in for InventoryService.move: same guard (no negative stock) and a movement id. */
const inventory: any = { move: async (i: any) => {
  let s = stock.docs.find(d => String(d.productId) === i.productId && String(d.branchId) === i.branchId);
  if (!s) { [s] = await stock.create([{ productId: new Types.ObjectId(i.productId), branchId: new Types.ObjectId(i.branchId), qty: 0 }]); }
  if (s.qty + i.qty < 0) throw new BadRequestException('Insufficient stock');
  s.qty += i.qty; return { stock: s, movement: { _id: new Types.ObjectId() } };
} };
const qtyOf = (p: any) => stock.docs.find(d => String(d.productId) === String(p._id))?.qty ?? 0;

const addProduct = async (o: any = {}) => (await products.create([{ sku: `G-${++seq}`, name: 'Chain', metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: new Types.ObjectId(CHAINS), grossMg: 3700, netMg: 3700, ...o }]))[0];
const lotDto = (o: any = {}) => ({ branchId: A, metal: 'GOLD' as const, karat: 22 as const, categoryId: CHAINS, pieces: 3, netMg: 11_000, ...o });
const convert = (lot: any, items: any[], opId = `op-${Math.random().toString(36).slice(2)}-xx`, user = owner) => svc.convert(String(lot._id), { opId, items }, user);

beforeEach(async () => {
  seq = 0; lots = new Fake(); moves = new Fake(); products = new Fake(); cats = new Fake(); stock = new Fake();
  await cats.create([{ _id: new Types.ObjectId(CHAINS), name: 'Chains', parentId: null, active: true }, { _id: new Types.ObjectId(RINGS), name: 'Rings', parentId: null, active: true }]);
  const productsSvc: any = { create: async (dto: any) => (await products.create([{ sku: `G-N${++seq}`, ...dto, categoryId: new Types.ObjectId(dto.categoryId), netMg: dto.netMg ?? dto.grossMg, purityPct: dto.purityPct ?? 91.6 }]))[0] };
  const numbering: any = { next: async () => `RNC1-BK-2627-${String(++seq).padStart(6, '0')}` };
  const branches: any = { assertAllExist: async () => undefined, findOne: async () => ({ name: 'Main' }) };
  svc = new BulkService(lots as any, moves as any, products as any, cats as any, fakeConn(lots, moves, products, stock) as any, inventory, productsSvc, numbering, branches);
});

describe('creating a combined lot', () => {
  it('records metal, purity, category, piece count and total weight, with an opening history row', async () => {
    const lot: any = await svc.create(lotDto(), owner);
    expect(lot).toMatchObject({ metal: 'GOLD', karat: 22, purityPct: 91.6, pieces: 3, netMg: 11_000, remainingPieces: 3, remainingNetMg: 11_000, status: 'OPEN' });
    expect(lot.lotNo).toMatch(/-BK-/);
    expect(moves.docs).toHaveLength(1); expect(moves.docs[0]).toMatchObject({ type: 'OPENING', pieces: 3, netMg: 11_000, remainingPieces: 3 });
  });
  it('validates: gold needs a karat, silver a purity, gross cannot be below net, category must exist, branch must be yours', async () => {
    await expect(svc.create(lotDto({ karat: undefined }), owner)).rejects.toThrow('karat');
    await expect(svc.create(lotDto({ metal: 'SILVER', karat: undefined }), owner)).rejects.toThrow('purityPct');
    await expect(svc.create(lotDto({ grossMg: 10_000 }), owner)).rejects.toThrow('Gross');
    await expect(svc.create(lotDto({ categoryId: new Types.ObjectId().toHexString() }), owner)).rejects.toThrow('category');
    await expect(svc.create(lotDto(), outsider)).rejects.toBeInstanceOf(NotFoundException);
    expect(lots.docs).toHaveLength(0);
  });
  it('the same request id twice is one lot', async () => {
    const a: any = await svc.create(lotDto({ requestId: 'req-1' }), owner), b: any = await svc.create(lotDto({ requestId: 'req-1' }), owner);
    expect(String(a._id)).toBe(String(b._id)); expect(lots.docs).toHaveLength(1);
  });
  it('purity defaults from the karat', () => {
    expect(lotPurity({ metal: 'GOLD', karat: 18 })).toBe(75); expect(lotPurity({ metal: 'GOLD', karat: 24 })).toBe(100); expect(lotPurity({ metal: 'SILVER', purityPct: 92.5 })).toBe(92.5);
  });
});

describe('turning the lot into individual products', () => {
  it('3 chains / 11 g: each piece taken out of the lot goes into branch stock, linked to the lot', async () => {
    const lot: any = await svc.create(lotDto(), owner);
    const p1 = await addProduct({ netMg: 3600, grossMg: 3600 });
    const r1: any = await convert(lot, [{ productId: String(p1._id), pieces: 1 }]);
    expect(r1.lot).toMatchObject({ remainingPieces: 2, remainingNetMg: 7_400, status: 'OPEN' });
    expect(qtyOf(p1)).toBe(1);
    const row = moves.docs.find(m => m.type === 'CONVERT');
    expect(row).toMatchObject({ pieces: -1, netMg: -3600, remainingPieces: 2, remainingNetMg: 7_400, sku: p1.sku }); expect(String(row.productId)).toBe(String(p1._id)); expect(row.stockMovementId).toBeTruthy();

    const r2: any = await convert(lot, [{ newProduct: { name: 'Chain B', categoryId: CHAINS, subcategoryId: SUB, metal: 'GOLD', karat: 22, grossMg: 3700, netMg: 3700 }, pieces: 2 }]);
    expect(r2.lot).toMatchObject({ remainingPieces: 0, remainingNetMg: 0, status: 'CONSUMED' });     // 11.000 − 3.600 − 2×3.700 = 0
    expect(stock.docs.reduce((s, d) => s + d.qty, 0)).toBe(3);                                       // 3 pieces now exist as individual stock, none left in the lot
  });
  it('cannot take more pieces or more weight than is left; the lot is untouched', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct({ netMg: 3700 });
    await expect(convert(lot, [{ productId: String(p._id), pieces: 4 }])).rejects.toThrow('more than is left');
    const heavy = await addProduct({ netMg: 4000, grossMg: 4000 });
    await expect(convert(lot, [{ productId: String(heavy._id), pieces: 3 }])).rejects.toThrow('more than is left');
    expect(lots.docs[0]).toMatchObject({ remainingPieces: 3, remainingNetMg: 11_000 }); expect(stock.docs).toHaveLength(0);
  });
  it('sending the same conversion again deducts nothing more (no double deduction)', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct();
    await convert(lot, [{ productId: String(p._id), pieces: 1 }], 'op-same-0001');
    const again: any = await convert(lot, [{ productId: String(p._id), pieces: 1 }], 'op-same-0001');
    expect(again.replayed).toBe(true); expect(lots.docs[0]).toMatchObject({ remainingPieces: 2, remainingNetMg: 7_300 }); expect(qtyOf(p)).toBe(1);
    expect(moves.docs.filter(m => m.type === 'CONVERT')).toHaveLength(1);
  });
  it('is all-or-nothing: if one item fails, nothing was deducted or stocked', async () => {
    const lot: any = await svc.create(lotDto(), owner), ok = await addProduct(), heavy = await addProduct({ netMg: 9000, grossMg: 9000 });
    await expect(convert(lot, [{ productId: String(ok._id), pieces: 1 }, { productId: String(heavy._id), pieces: 1 }])).rejects.toThrow('more than is left');
    expect(lots.docs[0]).toMatchObject({ remainingPieces: 3, remainingNetMg: 11_000 }); expect(qtyOf(ok)).toBe(0);
    expect(moves.docs.filter(m => m.type === 'CONVERT')).toHaveLength(0);
  });
  it('only the same kind of piece: metal, karat and category must match', async () => {
    const lot: any = await svc.create(lotDto(), owner);
    await expect(convert(lot, [{ productId: String((await addProduct({ karat: 18, purityPct: 75 }))._id), pieces: 1 }])).rejects.toThrow('22K');
    await expect(convert(lot, [{ productId: String((await addProduct({ categoryId: new Types.ObjectId(RINGS) }))._id), pieces: 1 }])).rejects.toThrow('category');
    await expect(convert(lot, [{ productId: String((await addProduct({ metal: 'SILVER', karat: undefined }))._id), pieces: 1 }])).rejects.toThrow('metal');
    await expect(convert(lot, [{ pieces: 1 }])).rejects.toThrow('either an existing product');
    const silver: any = await svc.create(lotDto({ metal: 'SILVER', karat: undefined, purityPct: 92.5 }), owner);
    await expect(convert(silver, [{ productId: String((await addProduct({ metal: 'SILVER', karat: undefined, purityPct: 80 }))._id), pieces: 1 }])).rejects.toThrow('purity');
  });
  it('gross weight is tracked too when it was entered', async () => {
    const lot: any = await svc.create(lotDto({ grossMg: 11_600 }), owner), p = await addProduct({ netMg: 3700, grossMg: 3900 });
    const r: any = await convert(lot, [{ productId: String(p._id), pieces: 2 }]);
    expect(r.lot).toMatchObject({ remainingPieces: 1, remainingNetMg: 3_600, remainingGrossMg: 3_800 });
  });
  it('another branch\'s owner cannot use the lot', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct();
    await expect(convert(lot, [{ productId: String(p._id), pieces: 1 }], undefined, outsider)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('weight left over after the last piece', () => {
  it('the owner closes it with a recorded variance; the lot is then fully accounted for', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct({ netMg: 3600, grossMg: 3600 });
    const r: any = await convert(lot, [{ productId: String(p._id), pieces: 3 }]);              // 10.800 g of 11.000 g
    expect(r.lot).toMatchObject({ remainingPieces: 0, remainingNetMg: 200, status: 'OPEN' });
    await expect(convert(lot, [{ productId: String(p._id), pieces: 1 }])).rejects.toBeInstanceOf(BadRequestException);
    const closed: any = await svc.closeWithVariance(String(lot._id), { reason: 'polish loss' }, owner);
    expect(closed).toMatchObject({ remainingNetMg: 0, status: 'CONSUMED' });
    expect(moves.docs.find(m => m.type === 'VARIANCE')).toMatchObject({ netMg: -200, note: 'polish loss' });
  });
  it('cannot close while pieces are still left', async () => {
    const lot: any = await svc.create(lotDto(), owner);
    await expect(svc.closeWithVariance(String(lot._id), { reason: 'oops' }, owner)).rejects.toThrow('piece(s) are still left');
  });
});

describe('admin: undo, void, adjust', () => {
  it('undo gives the pieces and weight back to the lot and takes the stock out again — once', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct();
    await convert(lot, [{ productId: String(p._id), pieces: 2 }], 'op-undo-0001');
    const back: any = await svc.undoConvert(String(lot._id), { opId: 'op-undo-0001', reason: 'wrong item' }, admin);
    expect(back).toMatchObject({ remainingPieces: 3, remainingNetMg: 11_000, status: 'OPEN' }); expect(qtyOf(p)).toBe(0);
    await expect(svc.undoConvert(String(lot._id), { opId: 'op-undo-0001', reason: 'again' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    expect(lots.docs[0]).toMatchObject({ remainingPieces: 3, remainingNetMg: 11_000 });
  });
  it('undo is refused when the pieces were already sold', async () => {
    const lot: any = await svc.create(lotDto(), owner), p = await addProduct();
    await convert(lot, [{ productId: String(p._id), pieces: 2 }], 'op-sold-0001');
    stock.docs[0].qty = 1;                                                                      // one of the two was sold
    await expect(svc.undoConvert(String(lot._id), { opId: 'op-sold-0001', reason: 'x' }, admin)).rejects.toThrow('already sold');
    expect(lots.docs[0]).toMatchObject({ remainingPieces: 1 }); expect(stock.docs[0].qty).toBe(1);
  });
  it('void works only on an untouched lot', async () => {
    const a: any = await svc.create(lotDto(), owner), b: any = await svc.create(lotDto(), owner), p = await addProduct();
    expect(await svc.voidLot(String(a._id), { reason: 'entered twice' }, admin)).toMatchObject({ status: 'VOID', remainingPieces: 0 });
    await convert(b, [{ productId: String(p._id), pieces: 1 }]);
    await expect(svc.voidLot(String(b._id), { reason: 'x' }, admin)).rejects.toThrow('already been used');
    await expect(convert(a, [{ productId: String(p._id), pieces: 1 }])).rejects.toThrow('void');
  });
  it('a purchase can take back its own untouched lot, but not a used one', async () => {
    const lot: any = await svc.create(lotDto(), owner); lots.docs[0].source = { kind: 'PURCHASE', purchaseId: 'P1' };
    await expect(svc.voidForPurchase(String(lot._id), 'OTHER', admin, {} as any)).rejects.toThrow('not found');
    await svc.voidForPurchase(String(lot._id), 'P1', admin, {} as any); expect(lots.docs[0].status).toBe('VOID');
    const used: any = await svc.create(lotDto(), owner); lots.docs[1].source = { kind: 'PURCHASE', purchaseId: 'P2' };
    await convert(used, [{ productId: String((await addProduct())._id), pieces: 1 }]);
    await expect(svc.voidForPurchase(String(used._id), 'P2', admin, {} as any)).rejects.toThrow('already been used');
  });
  it('adjust corrects what is left but never below zero', async () => {
    const lot: any = await svc.create(lotDto(), owner), id = String(lot._id);
    await expect(svc.adjust(id, { pieces: -4, netMg: 0, reason: 'too many' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    expect(await svc.adjust(id, { pieces: 0, netMg: -500, reason: 'weighed again' }, admin)).toMatchObject({ remainingNetMg: 10_500 });
    expect(await svc.adjust(id, { pieces: -3, netMg: -10_500, reason: 'lost' }, admin)).toMatchObject({ remainingPieces: 0, status: 'CONSUMED' });
  });
});
