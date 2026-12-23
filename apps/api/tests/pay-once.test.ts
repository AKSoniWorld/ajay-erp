import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { once } from '../src/common/utils/once';
import { Fake, fakeConn } from './helpers/fake-collection';

/** Regression: a payment sent again after a lost answer was recorded a second time. The real services run; only the database is stubbed. */
const BRANCH = new Types.ObjectId().toHexString(), CUST = new Types.ObjectId().toHexString(), OTHER = new Types.ObjectId().toHexString();
const user: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [BRANCH] };
/** A collection with the unique requestId index the schema asks for. */
const withUniqueId = () => { const f = new Fake(), create = f.create.bind(f);
  f.create = async (rows: any, o?: any) => { for (const r of [rows].flat()) if (r.requestId && f.docs.some(d => d.requestId === r.requestId)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 }); return create(rows, o); }; return f; };

let accounts: any, dairy: any, balances: Fake, ledger: Fake, payments: Fake, schemes: Fake, dairyLedger: Fake, scheme: string;
beforeEach(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  const { AccountsService } = await import('../src/modules/accounts/accounts.service'), { DairyService } = await import('../src/modules/dairy/dairy.service');
  balances = new Fake(); ledger = withUniqueId(); payments = withUniqueId(); schemes = new Fake(); dairyLedger = new Fake();
  const counters = new Fake(), branches: any = { assertAllExist: async () => undefined, findOne: async () => ({ invoicePrefix: 'RNC1' }) }, customers: any = { findOne: async () => ({ name: 'Anita', mobile: '9811111111' }) };
  accounts = new AccountsService(balances as any, ledger as any, {} as any, {} as any, counters as any, fakeConn(balances, ledger, counters) as any, branches, customers, {} as any);
  dairy = new DairyService(schemes as any, payments as any, dairyLedger as any, counters as any, {} as any, {} as any, fakeConn(schemes, payments, dairyLedger, counters) as any, branches, customers);
  await balances.create({ customerId: new Types.ObjectId(CUST), advancePaise: 0, duePaise: 500_000 });
  scheme = String((await schemes.create({ schemeNo: 'RNC1-DY-1', customerId: new Types.ObjectId(CUST), branchId: new Types.ObjectId(BRANCH), startDate: new Date(), monthlyPaise: 100_000, durationMonths: 11, schemeType: 'BONUS', bonusInstallments: 1, paidPaise: 0, balancePaise: 0 }))._id);
});
const cash = (amountPaise: number, requestId?: string) => ({ branchId: BRANCH, amountPaise, mode: 'CASH' as const, ...(requestId && { requestId }) });
const bal = () => balances.docs[0];

describe('a payment sent twice with the same id', () => {
  it('advance: one receipt, and the repeat says it was saved earlier', async () => {
    const id = randomUUID(), a = await accounts.receiveAdvance(CUST, cash(200_000, id), user), b = await accounts.receiveAdvance(CUST, cash(200_000, id), user);
    expect(a.savedEarlierAt).toBeUndefined(); expect(b).toMatchObject({ receiptNo: a.receiptNo, advancePaise: 200_000 }); expect(b.savedEarlierAt).toBeInstanceOf(Date);
    expect(bal().advancePaise).toBe(200_000); expect(ledger.docs).toHaveLength(1);
  });
  it('due payment: one receipt, also when it cleared the whole due', async () => {
    const id = randomUUID(), a = await accounts.collectDue(CUST, cash(500_000, id), user), b = await accounts.collectDue(CUST, cash(500_000, id), user);
    expect(b).toMatchObject({ receiptNo: a.receiptNo, duePaise: 0 }); expect(bal().duePaise).toBe(0); expect(ledger.docs).toHaveLength(1);
  });
  it('advance refund: paid out once', async () => {
    await accounts.receiveAdvance(CUST, cash(300_000), user);
    const body = { amountPaise: 100_000, mode: 'UPI' as const, reason: 'changed mind', requestId: randomUUID() };
    await accounts.refundAdvance(CUST, body, user); expect(await accounts.refundAdvance(CUST, body, user)).toMatchObject({ advancePaise: 200_000 }); expect(bal().advancePaise).toBe(200_000);
  });
  it('dairy instalment: one receipt, also for the last one that adds the bonus', async () => {
    const body = { amountPaise: 1_100_000, mode: 'UPI' as const, requestId: randomUUID() };
    const a = await dairy.collect(scheme, body, user), b = await dairy.collect(scheme, body, user);
    expect(b.receiptNo).toBe(a.receiptNo); expect(b.scheme.status).toBe('COMPLETED'); expect(b.savedEarlierAt).toBeInstanceOf(Date);
    expect(payments.docs).toHaveLength(1); expect(schemes.docs[0]).toMatchObject({ paidPaise: 1_100_000, balancePaise: 1_200_000 });
  });
});

describe('the repeat arrives while the first one is still being saved', () => {
  /** The first look-up finds nothing, as it would then. */
  const lateBy = (f: Fake) => { const find = f.findOne.bind(f); let n = 0; f.findOne = (q: any) => (q.requestId && n++ === 0 ? find({ requestId: 'none' }) : find(q)); };
  it('is answered with the first receipt and changes nothing', async () => {
    const id = randomUUID(), a = await accounts.receiveAdvance(CUST, cash(200_000, id), user); lateBy(ledger);
    expect((await accounts.receiveAdvance(CUST, cash(200_000, id), user)).receiptNo).toBe(a.receiptNo); expect(bal().advancePaise).toBe(200_000); expect(ledger.docs).toHaveLength(1);
  });
  it('also when the first one used up the due or the last instalment', async () => {
    const id = randomUUID(), a = await accounts.collectDue(CUST, cash(500_000, id), user); lateBy(ledger);
    expect((await accounts.collectDue(CUST, cash(500_000, id), user)).receiptNo).toBe(a.receiptNo);
    const body = { amountPaise: 1_100_000, mode: 'CASH' as const, requestId: randomUUID() }, d = await dairy.collect(scheme, body, user); lateBy(payments);
    expect((await dairy.collect(scheme, body, user)).receiptNo).toBe(d.receiptNo); expect(schemes.docs[0].paidPaise).toBe(1_100_000);
  });
});

describe('what must still work', () => {
  it('two real payments of the same amount are two payments', async () => {
    await accounts.collectDue(CUST, cash(100_000, randomUUID()), user); await accounts.collectDue(CUST, cash(100_000, randomUUID()), user); await accounts.collectDue(CUST, cash(100_000), user);
    expect(bal().duePaise).toBe(200_000); expect(ledger.docs).toHaveLength(3);
  });
  it('the same id with other details is refused and says what was saved', async () => {
    const id = randomUUID(), a = await accounts.collectDue(CUST, cash(200_000, id), user);
    for (const [who, body] of [[CUST, cash(300_000, id)], [CUST, { ...cash(200_000, id), mode: 'UPI' }], [OTHER, cash(200_000, id)]] as const)
      await expect(accounts.collectDue(who, body, user)).rejects.toThrow(new RegExp(`Already saved as receipt ${a.receiptNo}.*2,000`));
    await expect(accounts.receiveAdvance(CUST, cash(200_000, id), user)).rejects.toThrow('Already saved'); expect(bal().duePaise).toBe(300_000);
    const r = randomUUID(); await dairy.collect(scheme, { amountPaise: 100_000, mode: 'CASH', requestId: r }, user);
    await expect(dairy.collect(scheme, { amountPaise: 200_000, mode: 'CASH', requestId: r }, user)).rejects.toThrow('Already saved');
  });
  it('a refused payment can be corrected and sent again with the same id', async () => {
    const id = randomUUID(); await expect(accounts.collectDue(CUST, cash(900_000, id), user)).rejects.toThrow('exceeds the outstanding due');
    expect((await accounts.collectDue(CUST, cash(500_000, id), user)).savedEarlierAt).toBeUndefined(); expect(bal().duePaise).toBe(0);
  });
  it('once() passes a real failure on', async () => { await expect(once('x', async () => null, async () => { throw new Error('no'); })).rejects.toThrow('no'); });
});
