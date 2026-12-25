import { beforeEach, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Shop, makeShop } from './helpers/shop';

/** Hallmarked pieces that move to another branch: 10 chains at branch A, three of them with a HUID. */
let s: Shop, A: string, B: string, inB: AuthUser, inA: AuthUser;
const oid = (x: string) => new Types.ObjectId(x);
const huid = (h: string, branchId = A, o: any = {}) => s.db.huids.create({ huid: h, productId: oid(s.ids.PROD), branchId: oid(branchId), ...o });
beforeEach(async () => {
  s = await makeShop(); ({ A, B } = s.ids); const who = (role: AuthUser['role'], ...branchIds: string[]): AuthUser => ({ id: new Types.ObjectId().toHexString(), name: role, role, branchIds });
  inA = who('OWNER', A); inB = who('OWNER', B); for (const h of ['AA1111', 'BB2222', 'CC3333']) await huid(h);
});
const send = async (qty: number, huids?: string[]) => {
  const t = await s.services.transfers.create({ fromBranchId: A, toBranchId: B, items: [{ productId: s.ids.PROD, qty }], ...(huids && { huids: [{ productId: s.ids.PROD, huids }] }) }, inA); return String(t._id);
};
const seen = async (u: AuthUser, branchId?: string) => (await s.services.huid.list({ productId: s.ids.PROD, status: 'IN_STOCK', page: 1, limit: 100, ...(branchId && { branchId }) }, u)).items.map((h: any) => h.huid);
const line = (h: string) => [{ sku: 'G-1', productId: s.ids.PROD, qty: 1, huidRequired: true, huids: [h] }];

describe('HUIDs travel with their pieces', () => {
  it('chosen ones leave with the goods and can be billed at the new branch once received', async () => {
    const id = await send(1, ['bb2222']);
    expect(await seen(inA)).toEqual(['AA1111', 'CC3333']); expect(await seen(inB)).toEqual([]);
    await expect(s.services.huid.checkLines(line('BB2222'))).rejects.toThrow('on its way to another branch');
    await s.services.transfers.accept(id, {}, inB);
    expect(await seen(inB, B)).toEqual(['BB2222']); await expect(s.services.huid.checkLines(line('BB2222'))).resolves.toBeUndefined();
    expect(s.db.huids.docs.find(h => h.huid === 'BB2222').events.map((e: any) => e.type)).toEqual(['SENT', 'RECEIVED']);
    expect(s.db.transfers.docs[0].items[0].huids).toEqual(['BB2222']);
  });
  it('nothing has to be chosen when all pieces go, or when the item has no HUID', async () => {
    const id = await send(10); await s.services.transfers.accept(id, {}, s.user); expect((await seen(inB)).sort()).toEqual(['AA1111', 'BB2222', 'CC3333']);
    s.db.huids.docs = []; s.db.stock.docs.find(x => String(x.branchId) === A).qty = 5; await expect(send(2)).resolves.toBeTruthy();
  });
  it('asks when it cannot know; refuses wrong, double and too many; and nothing moves when it refuses', async () => {
    await expect(send(2)).rejects.toThrow('choose which HUIDs go'); await expect(send(1, ['ZZ9999'])).rejects.toThrow('not in stock at the sending branch');
    await expect(send(1, ['AA1111', 'BB2222'])).rejects.toThrow('more HUIDs than pieces'); await expect(send(2, ['AA1111', 'aa1111'])).rejects.toThrow('twice'); await expect(send(9)).rejects.toThrow('choose');
    await expect(send(9, ['AA1111'])).rejects.toThrow('at least 2');                                             // one piece stays, so at most one HUID can stay
    expect(s.db.stock.docs.find(x => String(x.branchId) === A).qty).toBe(10); expect(await seen(inA)).toHaveLength(3);
  });
  it('an item that needs its HUID on the bill cannot be sent without; an optional one can', async () => {
    await expect(send(1, [])).resolves.toBeTruthy();
    s.db.products.docs[0].huidRequired = true; await expect(send(1, [])).rejects.toThrow('choose at least 1');
  });
  it('sold at one branch and returned: the HUID stays with the branch that sold it', async () => {
    const inv = { invoiceId: new Types.ObjectId().toHexString(), invoiceNumber: 'R-1', userId: s.user.id, branchId: B };
    await s.services.huid.markSold(line('AA1111'), inv, {}); await s.services.huid.release(inv.invoiceId, 'CN-1', s.user.id, {}); expect(await seen(inB)).toEqual(['AA1111']);
  });
});

describe('goods that come back', () => {
  it('rejected or taken back: the HUIDs are in stock at the sending branch again', async () => {
    const id = await send(1, ['BB2222']); await s.services.transfers.reject(id, 'clasp is broken', inB); expect((await seen(inA)).sort()).toEqual(['AA1111', 'BB2222', 'CC3333']); expect(await seen(inB)).toEqual([]);
    expect(s.db.huids.docs.find(h => h.huid === 'BB2222').events.map((e: any) => e.type)).toEqual(['SENT', 'CAME_BACK']);
    const again = await send(1, ['BB2222']); await s.services.transfers.cancel(again, 'sent by mistake', inA); expect(await seen(inA)).toHaveLength(3); await expect(s.services.huid.checkLines(line('BB2222'))).resolves.toBeUndefined();
  });
});

describe('pieces that were transferred before HUIDs moved along', () => {
  const add = (huids: string[], u: AuthUser = { ...inB, role: 'OWNER' }) => s.services.huid.register({ productId: s.ids.PROD, branchId: B, huids }, u);
  it('typing the HUID at the new branch brings it over, only for as many pieces as are there', async () => {
    await expect(add(['AA1111'])).rejects.toThrow('Transfer the piece here first');
    await s.db.stock.create({ branchId: oid(B), productId: oid(s.ids.PROD), qty: 2 });
    await add(['aa1111', 'NEW111']); expect((await seen(inB)).sort()).toEqual(['AA1111', 'NEW111']); expect(await seen(inA)).toEqual(['BB2222', 'CC3333']);
    await expect(add(['BB2222', 'CC3333'])).rejects.toThrow('Transfer the piece here first'); await expect(add(['AA1111'])).rejects.toThrow('Already registered');
    s.db.huids.docs.find(h => h.huid === 'BB2222').status = 'SOLD'; await expect(add(['BB2222'])).rejects.toThrow('Already registered');
  });
});
