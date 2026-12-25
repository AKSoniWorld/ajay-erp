import 'reflect-metadata';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { buildQuote, newItemProblem, newRecordId } from '@ajay/shared';
import { CreateDraftDto } from '../src/modules/pos/dto/pos.dto';
import { NewProductDto } from '../src/modules/catalog/dto/catalog.dto';
import { makeTill } from './helpers/till';

const PHOTO = (c: string) => `/api/v1/uploads/${c.repeat(32)}.jpg`;
const payal = { name: 'Payal', metal: 'GOLD' as const, karat: 22 as const, grossMg: 5_200, netMg: 5_000, stoneValuePaise: 20_000 };
const line = (o: any = {}) => ({ productId: newRecordId(), qty: 1, makingType: 'PER_GRAM', makingValue: 40_000, newItem: payal, ...o });
const errors = async (Dto: any, v: any) => (await validate(plainToInstance(Dto, v) as any, { whitelist: true, forbidNonWhitelisted: true })).length;
let t: Awaited<ReturnType<typeof makeTill>>;
beforeEach(async () => { t = await makeTill(); });

describe('selling an item that is not in the system', () => {
  it('is priced from what is typed, becomes a hidden product, and stock ends at zero', async () => {
    const l = line({ qty: 2 }), inv = await t.sell([l, { productId: t.ids.CHAIN, qty: 1 }]);
    // 2 × (5 g × ₹7,000 + ₹200 stones + 5 g × ₹400 making)
    expect(inv.lines[0]).toMatchObject({ name: 'Payal', qty: 2, metalValue: 7_000_000, stoneValue: 40_000, making: 400_000, karat: 22, purityPct: 91.6, hsn: '7113' });
    expect(inv.lines[0].sku).toMatch(/^G-\d{6}$/);
    const p = t.products.docs.find(x => String(x._id) === l.productId)!;
    expect(p).toMatchObject({ name: 'Payal', sku: inv.lines[0].sku, active: false, soldDirectly: true, grossMg: 5_200, netMg: 5_000, makingType: 'PER_GRAM', makingValue: 40_000, stoneValuePaise: 20_000 });
    expect(t.qty(l.productId)).toBe(0);
    expect(t.moves.docs.filter(m => String(m.productId) === l.productId).map(m => [m.type, m.qty])).toEqual([['OPENING', 2], ['SALE', -2]]);
    expect(await t.pos.verify(String(inv._id), t.owner)).toEqual({ ok: true });
  });

  it('the till without internet comes to the same amount', async () => {
    const l = line(), inv = await t.sell([l]);
    const q = buildQuote({ products: {}, saleRates: { GOLD_22K: { ratePerGramPaise: 700_000 } }, exchangeRates: {}, lines: [l as any], taxMode: 'GST' });
    expect(q.totals.finalPayable).toBe(inv.totals.finalPayable);
  });

  it('its HUID is recorded and sold in the same step; one that exists already is refused', async () => {
    const l = line({ huids: ['nw1234'] }), inv = await t.sell([l]);
    expect(t.huid('NW1234')).toMatchObject({ status: 'SOLD', invoiceNumber: inv.number });
    await expect(t.sell([line({ huids: ['AA1111'] })])).rejects.toThrow('already in the system');
    await expect(t.sell([line({ huids: ['QQ1111', 'QQ2222'] })])).rejects.toThrow('more HUIDs than pieces');
  });

  it('when it comes back it is in stock and can be sold like any other item', async () => {
    const l = line({ huids: ['NW1234'] }), inv = await t.sell([l]);
    await t.pos.creditNote(String(inv._id), { reason: 'too small', refunds: [{ mode: 'CASH', amountPaise: inv.totals.finalPayable }] }, t.owner);
    expect(t.qty(l.productId)).toBe(1); expect(t.huid('NW1234').status).toBe('IN_STOCK');
    expect(t.products.docs.find(x => String(x._id) === l.productId)!.active).toBe(true);
    const again = await t.sell([{ productId: l.productId, qty: 1, huids: ['NW1234'] }]);
    expect(again.totals.finalPayable).toBe(inv.totals.finalPayable); expect(again.lines[0].sku).toBe(inv.lines[0].sku);
  });

  it('the same details cannot be sold twice under one id, and nothing stays behind when the bill fails', async () => {
    const l = line(); await t.sell([l]);
    await expect(t.sell([l])).rejects.toThrow('already in the system');
    const bad = line(), n = t.products.docs.length;
    const d: any = await t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [bad, { productId: t.ids.CHAIN, qty: 11 }] }, t.owner);
    await expect(t.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, t.owner)).rejects.toThrow('Insufficient stock');
    expect(t.products.docs.length).toBe(n); expect(t.qty(bad.productId)).toBeUndefined();
  });

  it('a draft can be changed and finished, also at the price an offline customer paid', async () => {
    const l = line(), d: any = await t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [l] }, t.owner);
    const e: any = await t.pos.updateDraft(String(d._id), { discountPaise: 10_000 }, t.owner);
    expect(e.lines[0].newItem).toMatchObject(payal);
    const paid = e.totals.finalPayable - 5_000, inv: any = await t.pos.finishAsCharged(String(d._id), { payablePaise: paid, payments: [{ mode: 'UPI', amountPaise: paid }], asOf: new Date(), offline: { provisionalNo: 'OFF-1' } }, t.owner);
    expect(inv).toMatchObject({ status: 'FINAL' }); expect(inv.totals.finalPayable).toBe(paid); expect(t.qty(l.productId)).toBe(0);
  });

  it('asks for the details that are needed', async () => {
    expect(newItemProblem({ ...payal, karat: undefined })).toContain('karat'); expect(newItemProblem({ ...payal, netMg: 6_000 })).toContain('net weight');
    expect(newItemProblem({ name: 'Anklet', metal: 'SILVER', grossMg: 10 })).toContain('purity'); expect(newItemProblem(payal)).toBeNull();
    await expect(t.sell([line({ newItem: { ...payal, karat: undefined } })])).rejects.toThrow('choose the karat');
    const body = { branchId: t.ids.BRANCH, lines: [line({ photo: PHOTO('a') })], printPhotos: false };
    expect(await errors(CreateDraftDto, body)).toBe(0);
    expect(await errors(CreateDraftDto, { ...body, lines: [line({ photo: 'https://elsewhere/x.jpg' })] })).toBe(1);
    expect(await errors(CreateDraftDto, { ...body, lines: [line({ newItem: { ...payal, sku: 'X' } })] })).toBe(1);
    expect(Types.ObjectId.isValid(newRecordId())).toBe(true); expect(new Set(Array.from({ length: 2_000 }, () => newRecordId())).size).toBe(2_000);
  });
});

describe('photos on a bill', () => {
  it('keeps the photo taken for the bill, else the main photo of the product at that time', async () => {
    t.products.docs.find(p => p.name === 'Chain')!.images = [PHOTO('b'), PHOTO('c')];
    const inv = await t.sell([{ productId: t.ids.CHAIN, qty: 1 }, { productId: t.ids.RING, qty: 1, photo: PHOTO('d') }, line({ photo: PHOTO('e') })]);
    expect(inv.lines.map((l: any) => l.photo)).toEqual([PHOTO('b'), PHOTO('d'), PHOTO('e')]);
    expect(t.products.docs.at(-1)!.images).toEqual([PHOTO('e')]);
    t.products.docs.find(p => p.name === 'Chain')!.images = [PHOTO('f')];
    const view = await t.pos.customerView(String(inv._id), t.owner);
    expect(view.items.map((i: any) => i.photo)).toEqual([PHOTO('b'), PHOTO('d'), PHOTO('e')]); expect(view.document.photos).toBe(true);
    expect(await t.pos.verify(String(inv._id), t.owner)).toEqual({ ok: true });
  });
  it('a new main photo between saving and finishing the bill is no price change, and photos can be switched off', async () => {
    const d: any = await t.pos.createDraft({ branchId: t.ids.BRANCH, customerId: t.ids.CUST, lines: [{ productId: t.ids.CHAIN, qty: 1 }], printPhotos: false }, t.owner);
    t.products.docs.find(p => p.name === 'Chain')!.images = [PHOTO('b')];
    const inv: any = await t.pos.finalize(String(d._id), { payments: [{ mode: 'CASH', amountPaise: d.totals.finalPayable }] }, t.owner);
    expect(inv.lines[0].photo).toBe(PHOTO('b')); expect((await t.pos.customerView(String(inv._id), t.owner)).document.photos).toBe(false);
  });
});

describe('a new product with its stock', () => {
  const ring = { name: 'Ring', categoryId: newRecordId(), metal: 'GOLD', karat: 22, grossMg: 4_000 };
  const add = (o: any = {}) => t.catalog.add({ ...ring, ...o }, t.owner.id) as Promise<any>;
  it('one piece when no number is given, none when 0 is typed or no branch is chosen', async () => {
    const id = (p: any) => String(p._id);
    expect(t.qty(id(await add({ branchId: t.ids.BRANCH })))).toBe(1);
    expect(t.qty(id(await add({ branchId: t.ids.BRANCH, openingQty: 5 })))).toBe(5);
    expect(t.qty(id(await add({ branchId: t.ids.BRANCH, openingQty: 0 })))).toBeUndefined();
    expect(t.qty(id(await add()))).toBeUndefined();
  });
  it('HUIDs are saved with it, or nothing is saved', async () => {
    const p = await add({ branchId: t.ids.BRANCH, openingQty: 2, huidRequired: true, huids: ['nw1111', 'NW2222'] });
    expect(t.huid('NW1111')).toMatchObject({ status: 'IN_STOCK' }); expect(String(t.huid('NW2222').productId)).toBe(String(p._id));
    const n = t.products.docs.length;
    await expect(add({ branchId: t.ids.BRANCH, huids: ['NW1111'] })).rejects.toThrow('Already registered');
    await expect(add({ branchId: t.ids.BRANCH, huids: ['NW3333', 'NW4444'] })).rejects.toThrow('one HUID per piece');
    expect(t.products.docs.length).toBe(n);
  });
  it('pieces added later bring their HUIDs', async () => {
    await t.inventory.adjust({ productId: t.ids.RING, branchId: t.ids.BRANCH, qty: 2, type: 'ADJUST', note: 'new pieces', huids: ['NW5555'] }, t.owner.id);
    expect(t.qty(t.ids.RING)).toBe(12); expect(t.huid('NW5555').status).toBe('IN_STOCK');
    await expect(t.inventory.adjust({ productId: t.ids.RING, branchId: t.ids.BRANCH, qty: -1, type: 'ADJUST', note: 'gone', huids: ['NW6666'] }, t.owner.id)).rejects.toThrow('one HUID per piece');
    await expect(t.inventory.adjust({ productId: t.ids.RING, branchId: t.ids.BRANCH, qty: 1, type: 'ADJUST', note: 'new', huids: ['NW5555'] }, t.owner.id)).rejects.toThrow('Already registered');
    expect(t.qty(t.ids.RING)).toBe(12);
  });
  it('the form takes it without a subcategory', async () => {
    expect(await errors(NewProductDto, { ...ring, branchId: t.ids.BRANCH, huids: ['NW1111'] })).toBe(0);
    expect(await errors(NewProductDto, { ...ring, subcategoryId: 'x' })).toBe(1); expect(await errors(NewProductDto, { ...ring, huids: ['12345'] })).toBe(1);
  });
});
