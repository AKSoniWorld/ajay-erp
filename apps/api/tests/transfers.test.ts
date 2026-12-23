import 'reflect-metadata';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Shop, makeShop } from './helpers/shop';

/** Transfers between branch owners: A sends, B accepts or rejects. 10 chains at A, none at B. */
let s: Shop, A: string, B: string, PROD: string, ownerA: AuthUser, ownerB: AuthUser, ownerC: AuthUser, tr: any;
const oid = (x: string) => new Types.ObjectId(x);
const qty = (b: string) => s.db.stock.docs.find(x => String(x.branchId) === b && String(x.productId) === PROD)?.qty ?? 0;
const send = (n = 2, u = ownerA, o: any = {}) => tr.create({ fromBranchId: A, toBranchId: B, items: [{ productId: PROD, qty: n }], ...o }, u);
const states = (t: any) => t.history.map((h: any) => h.status);
beforeEach(async () => {
  s = await makeShop(); ({ A, B, PROD } = s.ids); tr = s.services.transfers;
  const who = (...branchIds: string[]): AuthUser => ({ id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds });
  ownerA = who(A); ownerB = who(B); ownerC = who(new Types.ObjectId().toHexString());
});

describe('one branch owner sends, the other one accepts or rejects', () => {
  it('sent: the stock leaves the sender at once and arrives when the other owner accepts, without the admin', async () => {
    const t = await send(); expect(t.status).toBe('IN_TRANSIT'); expect([qty(A), qty(B)]).toEqual([8, 0]);
    await expect(tr.accept(String(t._id), {}, ownerA)).rejects.toThrow('Only the receiving branch can accept');
    const done = await tr.accept(String(t._id), { note: 'all there' }, ownerB);
    expect(states(done)).toEqual(['IN_TRANSIT', 'RECEIVED']); expect([qty(A), qty(B)]).toEqual([8, 2]);
    await expect(tr.accept(String(t._id), {}, ownerB)).rejects.toThrow('must be IN_TRANSIT'); expect(qty(B)).toBe(2);
    expect(s.db.stockMoves.docs.map(m => [m.type, m.qty, String(m.branchId) === A ? 'A' : 'B'])).toEqual([['TRANSFER_OUT', -2, 'A'], ['TRANSFER_IN', 2, 'B']]);
  });
  it('rejected: the pieces are the sender\'s stock again, with the reason', async () => {
    const t = await send(3); await expect(tr.reject(String(t._id), 'not ordered', ownerA)).rejects.toThrow('Only the receiving branch can reject');
    const r = await tr.reject(String(t._id), 'not ordered', ownerB);
    expect(r.status).toBe('REJECTED'); expect(r.history.at(-1).note).toBe('not ordered'); expect([qty(A), qty(B)]).toEqual([10, 0]);
    expect(s.db.stockMoves.docs.at(-1)).toMatchObject({ type: 'TRANSFER_IN', qty: 3, note: `${t.number} rejected: not ordered` });
    for (const again of [() => tr.accept(String(t._id), {}, ownerB), () => tr.cancel(String(t._id), 'too late', ownerA), () => tr.reject(String(t._id), 'twice', ownerB)]) await expect(again()).rejects.toThrow('must be');
    expect([qty(A), qty(B)]).toEqual([10, 0]);
  });
  it('the sender can take the goods back until the other owner has answered', async () => {
    const t = await send(); await expect(tr.cancel(String(t._id), 'wrong branch', ownerB)).rejects.toThrow('Only the sending branch');
    expect((await tr.cancel(String(t._id), 'wrong branch', ownerA)).status).toBe('CANCELLED'); expect(qty(A)).toBe(10);
    const u = await send(); await tr.accept(String(u._id), {}, ownerB); await expect(tr.cancel(String(u._id), 'too late', ownerA)).rejects.toThrow('must be'); expect([qty(A), qty(B)]).toEqual([8, 2]);
  });
  it('only the sending branch makes a transfer, only with stock it has, and others do not see it', async () => {
    await expect(send(1, ownerB)).rejects.toThrow('Only the branch that sends'); await expect(send(11)).rejects.toThrow('Not enough stock'); await expect(send(1, ownerA, { toBranchId: A })).rejects.toThrow('different branches');
    expect(s.db.transfers.docs).toHaveLength(0); expect(qty(A)).toBe(10);
    const t = await send(); await expect(tr.get(String(t._id), ownerC)).rejects.toThrow('not found'); await expect(tr.accept(String(t._id), {}, ownerC)).rejects.toThrow('not found');
    expect(await tr.branchNames()).toHaveLength(2);                                      // every owner can choose every branch
  });
  it('a lost answer: sent again, it is still one transfer', async () => {
    const a = await send(2, ownerA, { requestId: 'r1' }), b = await send(2, ownerA, { requestId: 'r1' }); expect(b.number).toBe(a.number); expect(s.db.transfers.docs).toHaveLength(1); expect(qty(A)).toBe(8);
  });
  it('lists what waits for whom', async () => {
    const t = await send(), list = async (u: AuthUser, o: any = {}) => (await tr.list({ page: 1, limit: 20, waiting: 'true', ...o }, u)).items.map((x: any) => x.number);
    expect(await list(ownerB)).toEqual([t.number]); expect(await list(ownerA)).toEqual([]); expect(await list(ownerC)).toEqual([]); expect(await list(s.user)).toEqual([t.number]);
    await tr.accept(String(t._id), {}, ownerB); expect(await list(ownerB)).toEqual([]);
  });
});

describe('transfers that were started when an approval came first', () => {
  const old = (status: string) => s.db.transfers.create({ number: 'OLD-1', fromBranchId: oid(A), toBranchId: oid(B), status, items: [{ productId: oid(PROD), sku: 'G-1', name: 'Chain', qty: 2 }], requestedBy: oid(ownerB.id), history: [{ status: 'PENDING', at: new Date(), by: ownerB.id }] });
  it.each(['PENDING', 'APPROVED'])('%s: the sending branch sends it now, or it ends without any stock change', async status => {
    const t = await old(status), id = String(t._id); expect((await tr.list({ page: 1, limit: 20, waiting: 'true' }, ownerA)).total).toBe(1);
    await expect(tr.accept(id, {}, ownerB)).rejects.toThrow('must be IN_TRANSIT'); await expect(tr.dispatch(id, {}, ownerB)).rejects.toThrow('Only the source branch');
    await tr.dispatch(id, {}, ownerA); expect(qty(A)).toBe(8); await tr.accept(id, {}, ownerB); expect([qty(A), qty(B)]).toEqual([8, 2]);
    const u = await old(status); await tr.reject(String(u._id), 'not needed', ownerB); const v = await old(status); await tr.cancel(String(v._id), 'not needed', ownerA); expect([qty(A), qty(B)]).toEqual([8, 2]);
  });
});

it('the forms take what the windows send', async () => {
  const D = await import('../src/modules/transfers/dto/transfer.dto'), errors = async (C: any, v: any) => (await validate(plainToInstance(C, v) as any, { whitelist: true, forbidNonWhitelisted: true })).length;
  const body = { fromBranchId: A, toBranchId: B, items: [{ productId: PROD, qty: 1 }], huids: [{ productId: PROD, huids: ['AB12CD'] }], requestId: 'x' };
  expect(await errors(D.CreateTransferDto, body)).toBe(0); expect(await errors(D.CreateTransferDto, { ...body, huids: [{ productId: PROD, huids: ['x'] }] })).toBe(1);
  expect(await errors(D.DispatchDto, {})).toBe(0); expect(await errors(D.TransferReasonDto, { reason: 'no' })).toBe(1); expect(await errors(D.TransferQueryDto, { waiting: 'true', limit: 1 })).toBe(0);
});
