import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { buildOfflineSalePayload, LEGACY_TAXMODE_ERROR, manualRateTooFar } from '@ajay/shared';
import { billing, CUST, person, PLAIN, PROD, REG, TYPED, UNREG, WITH_GST } from './helpers/billing';

/**
 * A bill saved offline must reach the books exactly as the customer was billed: GST or without GST, and with a rate typed for that bill.
 * Regression: the server used to refuse a bill that named a tax mode, and silently dropped a typed rate, so the bill went to review.
 */
const staff = person('STAFF'), owner = person('OWNER');
let b: Awaited<ReturnType<typeof billing>>;
beforeEach(async () => { b = await billing(); });

const till = (payablePaise: number, o: any = {}): Record<string, any> => buildOfflineSalePayload({ branchId: REG, customer: { _id: CUST, name: 'Anita', mobile: '9811111111' }, lines: [{ productId: PROD, qty: 1 }], taxMode: 'GST',
  payments: [{ mode: 'CASH', amountPaise: payablePaise }], payablePaise, offlineAt: new Date().toISOString(), provisionalNo: 'T-0001', ...o });
const push = async (payload: any, u = staff, clientUuid: string = randomUUID()) => (await b.sync.push(u, { deviceId: 'device-1', ops: [{ clientUuid, type: 'SALE', payload }] })).results[0];

describe('the bill the till saves offline', () => {
  it('names the tax mode and a typed rate, and leaves empty extras out', () => {
    expect(till(WITH_GST)).toMatchObject({ taxMode: 'GST', customerId: CUST }); expect(till(WITH_GST)).not.toHaveProperty('rateOverrides'); expect(till(WITH_GST)).not.toHaveProperty('discountPaise');
    const p = till(1, { taxMode: 'NON_GST', customer: { name: 'New', mobile: '9822222222', isNew: true }, rateOverrides: { GOLD_22K: 690_000 }, discountPaise: 50_000, allowDue: true });
    expect(p).toMatchObject({ taxMode: 'NON_GST', customer: { name: 'New', mobile: '9822222222' }, rateOverrides: { GOLD_22K: 690_000 }, discountPaise: 50_000, allowDue: true }); expect(p).not.toHaveProperty('customerId');
  });
});

describe('tax mode of a bill sent later', () => {
  it('GST and without GST both go through in a registered branch', async () => {
    expect(await push(till(WITH_GST))).toMatchObject({ status: 'APPLIED' });
    expect(await push(till(PLAIN, { taxMode: 'NON_GST' }))).toMatchObject({ status: 'APPLIED' });
    expect(b.invoices.docs.map(i => [i.status, i.taxMode, i.totals.gst, i.totals.finalPayable])).toEqual([['FINAL', 'GST', 225_000, WITH_GST], ['FINAL', 'NON_GST', 0, PLAIN]]);
    expect(b.invoices.docs[1].number).toContain('-BS-');                                                        // its own bill of supply series
  });
  it('an unregistered branch still cannot charge GST', async () => {
    const r = await push(till(WITH_GST, { branchId: UNREG }));
    expect(r.status).toBe('FAILED'); expect(r.error).toMatch(/unregistered branch/); expect(b.invoices.docs).toHaveLength(0);
    expect((await push(till(PLAIN, { branchId: UNREG, taxMode: 'NON_GST' }))).status).toBe('APPLIED');
  });
  it('a bill that names none (an older till) is taxed by the branch, and an unknown one is refused', async () => {
    const { taxMode: _none, ...old } = till(WITH_GST); expect((await push(old)).status).toBe('APPLIED'); expect(b.invoices.docs[0].taxMode).toBe('GST');
    expect((await push({ ...old, taxMode: 'HALF' })).status).toBe('FAILED');
  });
  it('a bill an older server refused is accepted when sent again, once', async () => {
    const id = randomUUID(), payload = till(PLAIN, { taxMode: 'NON_GST' });
    await b.ops.create({ clientUuid: id, userId: new Types.ObjectId(staff.id), status: 'FAILED', error: 'taxMode should not exist', payload });
    expect(LEGACY_TAXMODE_ERROR.test(b.ops.docs[0].error)).toBe(true);
    const first = await push(payload, staff, id), again = await push(payload, staff, id);
    expect(first.status).toBe('APPLIED'); expect(again.invoiceNumber).toBe(first.invoiceNumber); expect(b.invoices.docs).toHaveLength(1);
  });
});

describe('rate typed for a bill sent later', () => {
  const typed = (o: any = {}) => till(TYPED, { rateOverrides: { GOLD_22K: 690_000 }, ...o });
  it('the owner\'s rate is kept, not sent to review', async () => {
    expect(await push(typed(), owner)).toMatchObject({ status: 'APPLIED' });
    expect(b.invoices.docs[0].rates.GOLD_22K).toMatchObject({ ratePerGramPaise: 690_000, source: 'MANUAL', baseRatePerGramPaise: 700_000, overriddenBy: owner.id });
    expect(b.invoices.docs[0].totals.finalPayable).toBe(TYPED);
  });
  it('works together with a bill without GST', async () => {
    expect(await push(typed({ taxMode: 'NON_GST', payablePaise: 7_400_000, payments: [{ mode: 'CASH', amountPaise: 7_400_000 }] }), owner)).toMatchObject({ status: 'APPLIED' });
  });
  it('staff still cannot type a rate', async () => {
    const r = await push(typed(), staff); expect(r.status).toBe('FAILED'); expect(r.error).toMatch(/not allowed to change the metal rate/);
  });
  it('is checked against the shop\'s rate at the time of the sale, not today\'s', async () => {
    const soldAt = new Date(Date.now() - 60_000).toISOString();
    b.rateRows.push({ _id: new Types.ObjectId(), metal: 'GOLD', karat: 22, kind: 'SALE', ratePerGramPaise: 1_000_000, at: new Date(Date.now() - 30_000) });
    expect((await push(typed({ offlineAt: soldAt }), owner)).status).toBe('APPLIED');                         // 690 is near 700, far from 1,000
    expect((await push(typed(), owner)).error).toMatch(/more than 25%/);
  });
  it('the till and the server share one limit: 25% is allowed, more is not', () => {
    expect(manualRateTooFar(875_000, 700_000)).toBe(false); expect(manualRateTooFar(875_001, 700_000)).toBe(true); expect(manualRateTooFar(524_999, 700_000)).toBe(true);
  });
});
