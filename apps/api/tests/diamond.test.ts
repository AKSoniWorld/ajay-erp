import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let DiamondService: any, describeStones: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ DiamondService, describeStones } = await import('../src/modules/diamond/diamond.service'));
});
const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString(), CAT = new Types.ObjectId().toHexString(), SUB = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
let stones: Fake, pieces: Fake, products: Fake, stock: Fake, svc: any, seq: number;

beforeEach(() => {
  seq = 0; stones = new Fake(); pieces = new Fake(); products = new Fake(); stock = new Fake();
  const sc = stones.create.bind(stones);                                // a certificate number is unique in the real collection
  stones.create = async (arr: any, o?: any) => { for (const a of [].concat(arr)) if ((a as any).certNo && stones.docs.some(d => d.certNo === (a as any).certNo)) throw Object.assign(new Error('dup'), { code: 11000 }); return sc(arr, o); };
  const inventory: any = { move: async (i: any) => {
    let s = stock.docs.find(d => String(d.productId) === i.productId); if (!s) [s] = await stock.create([{ productId: new Types.ObjectId(i.productId), qty: 0 }] as any) as any;
    if (s.qty + i.qty < 0) throw new BadRequestException('Insufficient stock'); s.qty += i.qty; return {}; } };
  const productsSvc: any = { create: async (dto: any) => (await products.create([{ sku: `G-${String(++seq).padStart(6, '0')}`, active: true, ...dto }] as any))[0] };
  const numbering: any = { next: async () => `RNC1-DS-2627-${String(++seq).padStart(6, '0')}` }, branches: any = { assertAllExist: async () => undefined };
  svc = new DiamondService(stones as any, pieces as any, products as any, fakeConn(stones, pieces, products, stock) as any, inventory, productsSvc, numbering, branches);
});
const stone = (o: any = {}) => ({ branchId: A, shape: 'ROUND', caratHundredths: 25, colour: 'G', clarity: 'VS1', cut: 'EX', lab: 'IGI', costPaise: 40_000_00, pricePaise: 55_000_00, ...o });
const add = async (o: any = {}) => (await svc.createStones(stone(o), owner))[0];
const build = (ids: string[], o: any = {}) => svc.build({ branchId: A, name: 'Diamond Ring', categoryId: CAT, subcategoryId: SUB, metal: 'GOLD', karat: 18, grossMg: 4_200, netMg: 3_800, stoneIds: ids, ...o }, owner);
const line = (p: any, o: any = {}) => ({ productId: p._id, qty: 1, sku: p.sku, ...o });

describe('describing stones', () => {
  it('one line for the invoice: count, carats, colour/clarity range and certificates', () => {
    expect(describeStones([{ caratHundredths: 25, colour: 'G', clarity: 'VS1', lab: 'IGI', certNo: 'IGI123' }, { caratHundredths: 20, colour: 'H', clarity: 'VS2' }])).toBe('2 diamonds · 0.45 ct · G-H / VS1-VS2 · Cert IGI IGI123');
    expect(describeStones([{ kind: 'GEMSTONE', caratHundredths: 100 }])).toBe('1 stone · 1.00 ct');
  });
});

describe('stone register', () => {
  it('adds a graded, certified stone with its own number; identical stones can be added together', async () => {
    const s = await add({ certNo: 'igi123456' });
    expect(s).toMatchObject({ status: 'IN_STOCK', certNo: 'IGI123456', caratHundredths: 25 }); expect(s.stoneNo).toMatch(/-DS-/);
    expect((await svc.createStones(stone({ copies: 5 }), owner)).map((x: any) => x.stoneNo)).toHaveLength(5);
  });
  it('a certificate belongs to one stone; certified stones are entered one at a time; a gemstone needs its name', async () => {
    await add({ certNo: 'IGI1' }); await expect(add({ certNo: 'IGI1' })).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.createStones(stone({ copies: 2, certNo: 'IGI9' }), owner)).rejects.toThrow('one at a time'); await expect(svc.createStones(stone({ kind: 'GEMSTONE' }), owner)).rejects.toThrow('ruby');
    await expect(svc.createStones(stone({ branchId: B }), owner)).rejects.toThrow('Branch access denied');
  });
  it('only a stone in stock can be voided', async () => {
    const a = await add(), b = await add(); await svc.voidStone(String(a._id), 'wrong entry', owner); expect(stones.docs[0].status).toBe('VOID');
    const p = await build([String(b._id)]); expect(p.piece).toBeTruthy(); await expect(svc.voidStone(String(b._id), 'x y z', owner)).rejects.toThrow('in stock');
  });
});

describe('making a diamond piece', () => {
  it('makes an ordinary product with the stones\' value, one piece of stock, and marks the stones SET', async () => {
    const a = await add(), b = await add({ pricePaise: 30_000_00, costPaise: 20_000_00 });
    const r = await build([String(a._id), String(b._id)], { designNo: 'DR-7' });
    expect(r).toMatchObject({ stoneValuePaise: 85_000_00, stoneCostPaise: 60_000_00 }); expect(r.product).toMatchObject({ metal: 'GOLD', karat: 18, stoneValuePaise: 85_000_00, netMg: 3_800 });
    expect(stock.docs[0].qty).toBe(1); expect(stones.docs.map(s => s.status)).toEqual(['SET', 'SET']); expect(String(stones.docs[0].setInProductId)).toBe(String(r.product._id)); expect(pieces.docs[0]).toMatchObject({ status: 'ACTIVE', designNo: 'DR-7' });
  });
  it('only free stones of this branch, each stone once; nothing is changed when one is not available', async () => {
    const a = await add(), b = await add(), other = await add(); await build([String(other._id)]);
    await expect(build([String(a._id), String(a._id)])).rejects.toThrow('twice'); await expect(build([String(a._id), String(other._id)])).rejects.toThrow('already set');
    expect(stones.docs.find(s => String(s._id) === String(a._id)).status).toBe('IN_STOCK'); expect(products.docs).toHaveLength(1);                    // the failed attempt left nothing behind
    await expect(build([String(b._id)], { netMg: 5_000 })).rejects.toThrow('Net weight');
  });
  it('re-pricing a set stone updates its piece and the product', async () => {
    const a = await add(), r = await build([String(a._id)]); await svc.updatePrice(String(a._id), 70_000_00, owner);
    expect(pieces.docs[0].stoneValuePaise).toBe(70_000_00); expect(products.docs[0].stoneValuePaise).toBe(70_000_00);
    await svc.voidStone(String((await add())._id), 'x y z', owner); expect(r).toBeTruthy();
  });
});

describe('selling', () => {
  let p: any;
  beforeEach(async () => { const a = await add({ certNo: 'IGI55' }); p = (await build([String(a._id)])).product; });
  it('the stone details are copied onto the bill line; a piece is sold one at a time', async () => {
    const l: any = line(p); await svc.attach([l]); expect(l.diamond).toMatchObject({ count: 1, caratHundredths: 25 }); expect(l.diamond.summary).toContain('IGI IGI55'); expect(l.diamond.stones[0]).not.toHaveProperty('costPaise');
    await expect(svc.attach([line(p, { qty: 2 })])).rejects.toThrow('quantity must be 1');
    const plain: any = line({ _id: new Types.ObjectId(), sku: 'X' }); await svc.attach([plain]); expect(plain.diamond).toBeUndefined();        // ordinary products are untouched
  });
  it('finalizing sells the stones once; a second bill for the same piece is refused; a credit note puts them back', async () => {
    const l: any = line(p); await svc.attach([l]); const ctx = { invoiceId: new Types.ObjectId().toHexString(), invoiceNumber: 'RNC1-2627-000009', userId: owner.id };
    await svc.markSold([l], ctx, {} as any); expect(stones.docs[0]).toMatchObject({ status: 'SOLD', invoiceNumber: 'RNC1-2627-000009' });
    await expect(svc.attach([line(p)])).rejects.toThrow('already sold'); await expect(svc.markSold([l], { ...ctx, invoiceId: new Types.ObjectId().toHexString() }, {} as any)).rejects.toBeInstanceOf(ConflictException);
    await svc.release(ctx.invoiceId, 'CN-1', owner.id, {} as any, [new Types.ObjectId().toHexString()]); expect(stones.docs[0].status).toBe('SOLD');      // another item of the bill came back
    await svc.release(ctx.invoiceId, 'CN-1', owner.id, {} as any, [String(stones.docs[0].setInProductId)]); expect(stones.docs[0]).toMatchObject({ status: 'SET' }); expect(stones.docs[0].invoiceId).toBeUndefined();
    expect(stones.docs[0].events.map((e: any) => e.type)).toEqual(['ADDED', 'SET', 'SOLD', 'RETURNED']); await svc.attach([line(p)]);
  });
});

describe('taking a piece apart', () => {
  it('an unsold piece goes back to loose stones and its product is switched off', async () => {
    const a = await add(), p = (await build([String(a._id)])).product;
    expect(await svc.dismantle(String(p._id), 'customer changed design', owner)).toMatchObject({ stonesReturned: 1 });
    expect(stones.docs[0]).toMatchObject({ status: 'IN_STOCK' }); expect(stock.docs[0].qty).toBe(0); expect(products.docs[0].active).toBe(false); expect(pieces.docs[0].status).toBe('DISMANTLED');
    await expect(svc.dismantle(String(p._id), 'again', owner)).rejects.toThrow('No active');
    await build([String(a._id)]);                                                                         // the stone can be used again
  });
  it('a piece that was sold cannot be taken apart', async () => {
    const a = await add(), p = (await build([String(a._id)])).product; stock.docs[0].qty = 0;               // sold: no stock left
    await expect(svc.dismantle(String(p._id), 'oops', owner)).rejects.toThrow('not in stock any more'); expect(stones.docs[0].status).toBe('SET');
  });
});

describe('summary', () => {
  it('counts, carats, cost and value by status, and the margin on what was sold', async () => {
    const a = await add(), b = await add({ caratHundredths: 50, costPaise: 90_000_00, pricePaise: 120_000_00 }), c = await add();
    const p = (await build([String(a._id)])).product, l: any = line(p); await svc.attach([l]);
    await svc.markSold([l], { invoiceId: new Types.ObjectId().toHexString(), invoiceNumber: 'I1', userId: owner.id }, {} as any);
    const s = await svc.summary({}, owner);
    expect(s.byStatus.IN_STOCK).toMatchObject({ count: 2, caratHundredths: 75, costPaise: 130_000_00, pricePaise: 175_000_00 }); expect(s.byStatus.SOLD).toMatchObject({ count: 1 });
    expect(s.soldInPeriod).toMatchObject({ count: 1, costPaise: 40_000_00, pricePaise: 55_000_00, marginPaise: 15_000_00 }); expect(s.jewellery.active).toBe(1); expect(b && c).toBeTruthy();
  });
});
