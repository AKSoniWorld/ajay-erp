import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthUser } from '@ajay/shared';
import { Fake } from './helpers/fake-collection';

let RemindersService: any, istDay: any, dairyStatusFromPaid: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ RemindersService } = await import('../src/modules/reminders/reminders.service'));
  ({ istDay } = await import('../src/modules/messaging/messaging.service'));
  ({ dairyStatusFromPaid } = await import('../src/engines/dairy.engine'));
});
const A = new Types.ObjectId(), B = new Types.ObjectId().toHexString();
const owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [String(A)] };
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
let reminders: Fake, customers: Fake, schemes: Fake, accounts: Fake, ledger: Fake, enq: any[], svc: any, today: string, anita: any, dueOrders: any[];
beforeEach(async () => {
  today = istDay(); reminders = new Fake(); customers = new Fake(); schemes = new Fake(); accounts = new Fake(); ledger = new Fake(); (ledger as any).aggregate = async () => []; enq = [];
  anita = (await customers.create([{ name: 'Anita', mobile: '9876543210' }]))[0];
  const messaging: any = {
    customersWithDateOn: async (field: string, day: string) => customers.docs.filter(c => c[field]?.slice(5) === day.slice(5)),
    enqueue: async (i: any) => { enq.push(i); return { status: 'QUEUED', ...i }; }, dispatch: async () => ({}), list: async () => ({ items: [] }),
  };
  const loans: any = { dueRows: async () => [] }, karigars: any = { overdueJobs: async () => [] }, orders: any = { dueRows: async () => dueOrders };
  dueOrders = [];
  svc = new RemindersService(reminders as any, customers as any, schemes as any, accounts as any, ledger as any, loans, karigars, messaging, orders);
});
/** How many instalments a scheme started ~100 days ago has missed today (depends on the calendar day, so ask the engine). */
const missedNow = (s: any) => dairyStatusFromPaid({ start: s.startDate, monthly: s.monthlyPaise, durationMonths: s.durationMonths, type: s.schemeType, bonusInstallments: s.bonusInstallments }, s.paidPaise).missed;
const scheme = async (o: any = {}) => (await schemes.create([{ schemeNo: 'RNC1-DY-2627-000001', customerId: anita._id, branchId: A, startDate: new Date(Date.now() - 100 * 86_400_000), monthlyPaise: 2_000_00, durationMonths: 11, schemeType: 'NORMAL', bonusInstallments: 1, paidPaise: 0, balancePaise: 0, ...o }]))[0];

describe('what needs attention', () => {
  it('birthdays and anniversaries in the next days, nearest first', async () => {
    anita.dob = `1990-${addDays(today, 0).slice(5)}`; anita.anniversary = `2015-${addDays(today, 3).slice(5)}`;
    const r = await svc.list(owner, { days: 7 });
    expect(r.items.map((i: any) => [i.kind, i.daysAway])).toEqual([['BIRTHDAY', 0], ['ANNIVERSARY', 3]]);
    expect(r.items[0]).toMatchObject({ customerName: 'Anita', mobile: '9876543210', canMessage: true, title: 'Birthday today' });
    expect((await svc.list(owner, { days: 2 })).items.map((i: any) => i.kind)).toEqual(['BIRTHDAY']);          // anniversary is outside the window
  });
  it('custom orders that have to be handed over', async () => {
    dueOrders = [{ orderId: 'o1', customerId: String(anita._id), dueDate: addDays(today, -1), title: 'Order CO-1, Ring: with Ramesh' }];
    expect((await svc.list(owner, {})).items).toMatchObject([{ kind: 'ORDER', key: 'ORDER:o1', title: 'Order CO-1, Ring: with Ramesh', customerName: 'Anita', overdue: true, canMessage: false, ref: { orderId: 'o1' } }]);
  });
  it('an opted-out customer is shown but cannot be messaged', async () => {
    anita.dob = `1990-${today.slice(5)}`; anita.smsOptOut = true;
    expect((await svc.list(owner, { days: 0 })).items[0].canMessage).toBe(false);
  });
  it('scheme instalments that were missed disappear once paid', async () => {
    const s = await scheme();                                                                                       // started ~3 months ago, nothing paid
    const missed = missedNow(s), r = await svc.list(owner, {}); const d = r.items.find((i: any) => i.kind === 'DAIRY_DUE');
    expect(missed).toBeGreaterThanOrEqual(3); expect(d).toBeTruthy(); expect(d.amountPaise).toBe(missed * 2_000_00); expect(d.ref.schemeId).toBe(String(s._id));
    s.paidPaise = 11 * 2_000_00;                                                                                      // everything paid
    expect((await svc.list(owner, {})).items.some((i: any) => i.kind === 'DAIRY_DUE')).toBe(false);
  });
  it('another branch\'s schemes are not shown to an owner', async () => {
    await scheme({ branchId: new Types.ObjectId() });
    expect((await svc.list(owner, {})).items.filter((i: any) => i.kind === 'DAIRY_DUE')).toHaveLength(0);
  });
  it('a customer due unpaid for 15+ days is listed; a recent one is not', async () => {
    await accounts.create([{ customerId: anita._id, duePaise: 7_000_00 }]);
    (ledger as any).aggregate = async () => [{ _id: anita._id, at: new Date(Date.now() - 20 * 86_400_000) }];
    expect((await svc.list(owner, {})).items.find((i: any) => i.kind === 'DUE_PAYMENT')).toMatchObject({ amountPaise: 7_000_00, customerName: 'Anita' });
    (ledger as any).aggregate = async () => [{ _id: anita._id, at: new Date(Date.now() - 3 * 86_400_000) }];
    expect((await svc.list(owner, {})).items.some((i: any) => i.kind === 'DUE_PAYMENT')).toBe(false);
  });
  it('hand-written reminders: shown until done', async () => {
    const r: any = await svc.create({ title: 'Call about necklace order', dueDate: today, customerId: String(anita._id) }, owner);
    expect((await svc.list(owner, {})).items[0]).toMatchObject({ kind: 'CUSTOM', customerName: 'Anita' });
    await svc.done(String(r._id), owner);
    expect((await svc.list(owner, {})).items).toHaveLength(0);
    await expect(svc.done(String(r._id), owner)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('sending a reminder by SMS', () => {
  it('the text and figures come from the real record, once a day per reminder', async () => {
    const s = await scheme();
    const missed = missedNow(s);
    await svc.send({ kind: 'DAIRY_DUE', customerId: String(anita._id), schemeId: String(s._id) }, owner);
    expect(enq[0]).toMatchObject({ kind: 'DAIRY_DUE', vars: { schemeNo: 'RNC1-DY-2627-000001', months: missed }, dedupeKey: `DAIRY_DUE:${s._id}:${today}` });
    expect(enq[0].vars.amount.replace(/[^0-9]/g, '')).toBe(String(missed * 2_000 * 100));                            // ₹ amount from the real record
  });
  it('refuses things that are not true: no instalment pending, no due, no birthday recorded, another branch\'s scheme', async () => {
    const paid = await scheme({ paidPaise: 11 * 2_000_00 });
    await expect(svc.send({ kind: 'DAIRY_DUE', customerId: String(anita._id), schemeId: String(paid._id) }, owner)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.send({ kind: 'DUE_PAYMENT', customerId: String(anita._id) }, owner)).rejects.toThrow('no due');
    await expect(svc.send({ kind: 'BIRTHDAY', customerId: String(anita._id) }, owner)).rejects.toThrow('No date');
    const foreign = await scheme({ branchId: new Types.ObjectId(B) });
    await expect(svc.send({ kind: 'DAIRY_DUE', customerId: String(anita._id), schemeId: String(foreign._id) }, owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(enq).toHaveLength(0);
  });
});
