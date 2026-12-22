import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake, fakeConn } from './helpers/fake-collection';

let HuidService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ HuidService } = await import('../src/modules/huid/huid.service'));
});
const A = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
let huids: Fake, products: Fake, svc: any, held: number, product: any;
beforeEach(async () => {
  huids = new Fake(); products = new Fake(); held = 3;
  product = (await products.create([{ sku: 'G-000001', name: 'Chain', metal: 'GOLD', karat: 22 }]))[0];
  const stock: any = { aggregate: () => ({ session: async () => [{ qty: held }] }) };
  svc = new HuidService(huids as any, products as any, stock, fakeConn(huids) as any);
});
const reg = (list: string[]) => svc.register({ productId: String(product._id), branchId: A, huids: list }, owner);
const line = (o: any = {}) => ({ sku: 'G-000001', productId: product._id, qty: 1, huidRequired: true, huids: ['AB12CD'], ...o });

describe('registering', () => {
  it('stores HUIDs in capitals, one per piece, never more than the pieces held', async () => {
    await reg(['ab12cd', 'XY99ZZ']);
    expect(huids.docs.map(h => h.huid)).toEqual(['AB12CD', 'XY99ZZ']); expect(huids.docs[0]).toMatchObject({ status: 'IN_STOCK' });
    await expect(reg(['QQ11QQ', 'WW22WW'])).rejects.toThrow('cannot add 2 more');            // 3 pieces, 2 already have a HUID
    await expect(reg(['QQ11QQ'])).resolves.toBeTruthy();
  });
  it('a HUID exists once: duplicates in the list or in the register are refused', async () => {
    await expect(reg(['AB12CD', 'ab12cd'])).rejects.toThrow('twice');
    await reg(['AB12CD']);
    await expect(reg(['AB12CD'])).rejects.toBeInstanceOf(ConflictException);
  });
  it('another branch\'s owner cannot register here', async () => {
    await expect(svc.register({ productId: String(product._id), branchId: new Types.ObjectId().toHexString(), huids: ['AB12CD'] }, owner)).rejects.toThrow('Branch access denied');
  });
});

describe('billing', () => {
  beforeEach(async () => { await reg(['AB12CD', 'XY99ZZ']); });
  it('a HUID-required item needs one valid in-stock HUID per piece', async () => {
    await expect(svc.checkLines([line({ huids: [] })])).rejects.toThrow('enter 1 HUID');
    await expect(svc.checkLines([line({ qty: 2, huids: ['AB12CD'] })])).rejects.toThrow('enter 2 HUIDs');
    await expect(svc.checkLines([line({ huids: ['NOPE12'] })])).rejects.toThrow('not registered');
    await expect(svc.checkLines([line({ huids: ['ab12cd'] })])).resolves.toBeUndefined();             // typed in lower case is fine
    await expect(svc.checkLines([line({ huidRequired: false, huids: [] })])).resolves.toBeUndefined();   // not required: no HUID needed
  });
  it('a HUID must belong to that item and cannot be on the bill twice', async () => {
    const other = (await products.create([{ sku: 'G-000002', name: 'Ring', metal: 'GOLD', karat: 22 }]))[0];
    await expect(svc.checkLines([line({ productId: other._id, sku: 'G-000002' })])).rejects.toThrow('different item');
    await expect(svc.checkLines([line({ qty: 2, huids: ['AB12CD', 'AB12CD'] })])).rejects.toThrow('twice');
  });
  it('finalizing sells each HUID once; a second bill with it is refused; a credit note puts it back', async () => {
    const ctx = { invoiceId: new Types.ObjectId().toHexString(), invoiceNumber: 'RNC1-2627-000001', userId: owner.id };
    await svc.markSold([line()], ctx, {} as any);
    expect(huids.docs[0]).toMatchObject({ status: 'SOLD', invoiceNumber: 'RNC1-2627-000001' });
    await expect(svc.checkLines([line()])).rejects.toThrow('already sold (RNC1-2627-000001)');
    await expect(svc.markSold([line()], { ...ctx, invoiceId: new Types.ObjectId().toHexString() }, {} as any)).rejects.toBeInstanceOf(ConflictException);
    await svc.release(ctx.invoiceId, 'CN-1', owner.id, {} as any);
    expect(huids.docs[0]).toMatchObject({ status: 'IN_STOCK' }); expect(huids.docs[0].invoiceId).toBeUndefined();
    expect(huids.docs[0].events.map((e: any) => e.type)).toEqual(['REGISTERED', 'SOLD', 'RETURNED']);
    await expect(svc.checkLines([line()])).resolves.toBeUndefined();
  });
  it('lookup tells where a piece is; a voided HUID cannot be sold', async () => {
    const found = await svc.lookup('ab12cd', owner); expect(found).toMatchObject({ huid: 'AB12CD', status: 'IN_STOCK', product: { sku: 'G-000001' } });
    await svc.voidHuid(String(huids.docs[0]._id), 'engraving error', owner);
    await expect(svc.checkLines([line()])).rejects.toThrow('not available');
    await expect(svc.voidHuid(String(huids.docs[0]._id), 'again', owner)).rejects.toBeInstanceOf(BadRequestException);
  });
});
