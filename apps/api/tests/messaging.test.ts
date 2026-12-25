import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { Fake } from './helpers/fake-collection';

let MessagingService: any, istDay: any, toSmsNumber: any, render: any, HttpGatewayProvider: any, NoProvider: any, ConsoleProvider: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ MessagingService, istDay, toSmsNumber, render } = await import('../src/modules/messaging/messaging.service'));
  ({ HttpGatewayProvider, NoProvider, ConsoleProvider } = await import('../src/modules/messaging/sms.provider'));
});

describe('SMS gateway (any HTTP gateway through templates)', () => {
  const ok = (text = 'OK') => ({ ok: true, status: 200, text: async () => text });
  it('fills {{to}} {{message}} in URL, headers and a JSON body, escaping each properly', async () => {
    const calls: any[] = [];
    const p = new HttpGatewayProvider({ url: 'https://gw.example/send?to={{to}}&sender={{sender}}', method: 'POST', headers: '{"authkey":"K-{{templateId}}"}',
      body: '{"to":"{{to}}","text":"{{message}}"}', contentType: 'application/json', sender: 'AJAYJW' }, async (u: string, i: any) => { calls.push([u, i]); return ok('{"type":"success"}'); });
    const r = await p.send({ to: '919876543210', message: 'Hi "Anita" & co\nline2', templateId: 'T1' });
    expect(r.ok).toBe(true);
    expect(calls[0][0]).toBe('https://gw.example/send?to=919876543210&sender=AJAYJW');
    expect(calls[0][1].headers).toMatchObject({ authkey: 'K-T1', 'Content-Type': 'application/json' });
    expect(JSON.parse(calls[0][1].body)).toEqual({ to: '919876543210', text: 'Hi "Anita" & co\nline2' });      // quotes and newline survive
  });
  it('a GET gateway URL-encodes the message; a non-2xx or a non-matching answer is a failure', async () => {
    let url = '';
    const g = new HttpGatewayProvider({ url: 'https://g/api?to={{to}}&msg={{message}}', method: 'GET', contentType: 'application/json' }, async (u: string) => { url = u; return ok('queued'); });
    await g.send({ to: '91999', message: 'a b&c' }); expect(url).toBe('https://g/api?to=91999&msg=a%20b%26c');
    expect((await new HttpGatewayProvider({ url: 'https://g', method: 'GET', contentType: 'x' }, async () => ({ ok: false, status: 401, text: async () => 'bad key' })).send({ to: '1', message: 'm' })).error).toContain('401');
    expect((await new HttpGatewayProvider({ url: 'https://g', method: 'GET', contentType: 'x', successRegex: 'success' }, async () => ok('error 12')).send({ to: '1', message: 'm' })).ok).toBe(false);
    expect((await new HttpGatewayProvider({ url: 'https://g', method: 'GET', contentType: 'x' }, async () => { throw new Error('timeout'); }).send({ to: '1', message: 'm' })).error).toBe('timeout');
  });
  it('with no gateway configured nothing is sent', async () => { expect(new NoProvider().configured).toBe(false); expect((await new NoProvider().send()).ok).toBe(false); });
});

describe('helpers', () => {
  it('Indian mobile numbers only; templates fill in', () => {
    expect(toSmsNumber('98765 43210')).toBe('919876543210'); expect(toSmsNumber('+91 98765-43210')).toBe('919876543210'); expect(toSmsNumber('12345')).toBeNull(); expect(toSmsNumber('5876543210')).toBeNull();
    expect(render('Dear {{name}}, {{x}}', { name: 'Anita' })).toBe('Dear Anita, ');
    expect(istDay(new Date('2026-03-01T19:00:00Z'))).toBe('2026-03-02');                           // 00:30 IST next day
  });
});

describe('outbox', () => {
  let msgs: Fake, customers: Fake, jobs: Fake, settings: Fake, sent: any[], provider: any, svc: any;
  const customer = async (o: any = {}) => (await customers.create([{ name: 'Anita', mobile: '9876543210', smsOptOut: false, ...o }]))[0];
  beforeEach(() => {
    msgs = new Fake(); customers = new Fake(); jobs = new Fake(); settings = new Fake(); sent = [];
    provider = { name: 'TEST', configured: true, send: async (m: any) => { sent.push(m); return { ok: true, ref: 'r1' }; } };
    // dedupeKey is unique in the real collection: emulate it
    const create = msgs.create.bind(msgs);
    msgs.create = async (input: any) => { for (const a of [].concat(input)) (a as any).attempts ??= 0;   // schema default
     for (const a of [].concat(input)) if ((a as any).dedupeKey && msgs.docs.some(d => d.dedupeKey === (a as any).dedupeKey)) throw Object.assign(new Error('dup'), { code: 11000 }); return create(input); };
    const jc = jobs.create.bind(jobs);
    jobs.create = async (a: any) => { if (jobs.docs.some(d => d.job === a.job && d.day === a.day)) throw Object.assign(new Error('dup'), { code: 11000 }); return jc(a); };
    svc = new MessagingService(msgs as any, settings as any, customers as any, jobs as any, provider);
  });

  it('queues a message with the customer\'s name and the shop name', async () => {
    const c = await customer(); const m = await svc.enqueue({ kind: 'BIRTHDAY', customerId: String(c._id) });
    expect(m).toMatchObject({ status: 'QUEUED', to: '919876543210', kind: 'BIRTHDAY' }); expect(m.body).toContain('Anita'); expect(m.body).toContain('Ajay Jewellers');
  });
  it('an opted-out customer or a bad number is recorded as SKIPPED and never sent', async () => {
    const out = await customer({ smsOptOut: true }), bad = await customer({ mobile: '12345' });
    expect((await svc.enqueue({ kind: 'CUSTOM', customerId: String(out._id), body: 'hello there' })).error).toContain('opted out');
    expect((await svc.enqueue({ kind: 'CUSTOM', customerId: String(bad._id), body: 'hello there' })).status).toBe('SKIPPED');
    await svc.dispatch(); expect(sent).toHaveLength(0);
  });
  it('the same dedupe key is one message (the daily job can run twice)', async () => {
    const c = await customer(); const a = await svc.enqueue({ kind: 'BIRTHDAY', customerId: String(c._id), dedupeKey: 'B:1' }), b = await svc.enqueue({ kind: 'BIRTHDAY', customerId: String(c._id), dedupeKey: 'B:1' });
    expect(String(a._id)).toBe(String(b._id)); expect(msgs.docs).toHaveLength(1);
  });
  it('dispatch sends queued messages once, marks them SENT, and retries failures up to 3 times', async () => {
    const c = await customer(); await svc.enqueue({ kind: 'CUSTOM', customerId: String(c._id), body: 'first message' });
    expect(await svc.dispatch()).toMatchObject({ sent: 1, failed: 0, pending: 0 }); expect(msgs.docs[0]).toMatchObject({ status: 'SENT', providerRef: 'r1' });
    expect((await svc.dispatch()).sent).toBe(0); expect(sent).toHaveLength(1);                                    // not sent twice
    provider.send = async () => ({ ok: false, error: 'gateway down' });
    await svc.enqueue({ kind: 'CUSTOM', customerId: String(c._id), body: 'second message' });
    await svc.dispatch(); expect(msgs.docs[1]).toMatchObject({ status: 'QUEUED', attempts: 1, error: 'gateway down' });
    await svc.dispatch(); await svc.dispatch(); expect(msgs.docs[1]).toMatchObject({ status: 'FAILED', attempts: 3 });
  });
  it('with no gateway the messages wait in the queue', async () => {
    const c = await customer(); svc = new MessagingService(msgs as any, settings as any, customers as any, jobs as any, new NoProvider());
    await svc.enqueue({ kind: 'CUSTOM', customerId: String(c._id), body: 'waiting' });
    expect(await svc.dispatch()).toMatchObject({ sent: 0, pending: 1, note: 'SMS gateway is not configured' });
  });

  it('daily job: greets today\'s birthdays and anniversaries once a year; once a day', async () => {
    await customer({ name: 'Anita', dob: '1990-11-28' }); await customer({ name: 'Ravi', mobile: '9812345678', anniversary: '2015-11-28' }); await customer({ name: 'Other', mobile: '9811111111', dob: '1990-11-29' });
    const now = new Date('2026-11-28T05:00:00Z');
    expect(await svc.runDailyJobs({ now })).toMatchObject({ day: '2026-11-28', birthdays: 1, anniversaries: 1, skipped: false });
    expect(await svc.runDailyJobs({ now })).toMatchObject({ skipped: true });                                       // second run the same day does nothing
    expect(await svc.runDailyJobs({ now, force: true })).toMatchObject({ birthdays: 0, anniversaries: 0 });         // forced run: dedupe still stops repeats
    expect(msgs.docs).toHaveLength(2);
  });
  it('29 February birthdays are greeted on 28 February in other years; switching a greeting off stops it', async () => {
    await customer({ dob: '1992-02-29' });
    expect((await svc.runDailyJobs({ now: new Date('2027-02-28T05:00:00Z') })).birthdays).toBe(1);
    await settings.create([{ key: 'global', enabled: { BIRTHDAY: false } }]);
    expect((await svc.runDailyJobs({ now: new Date('2028-02-29T05:00:00Z') })).birthdays).toBe(0);
  });
});
