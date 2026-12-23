import 'reflect-metadata';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { existsSync } from 'fs';
import { join } from 'path';
import { Types } from 'mongoose';
import { buildOfflineSalePayload, gstinCheckChar, gstinProblem, payModeLabel, ratesNotSetToday, upiLink } from '@ajay/shared';
import { DuePaymentDto, AdvanceRefundDto } from '../src/modules/accounts/dto/accounts.dto';
import { UpiDto } from '../src/modules/branches/dto/branch.dto';
import { CreateCustomerDto } from '../src/modules/customers/dto/customer.dto';
import { CustomersService } from '../src/modules/customers/customers.service';
import { CollectDto as PayDto } from '../src/modules/dairy/dto/dairy.dto';
import { FinalizeDto } from '../src/modules/pos/dto/pos.dto';
import { buildInvoiceDoc } from '../src/modules/print/docs';
import { RatesService } from '../src/modules/rates/rates.service';
import { Fake } from './helpers/fake-collection';
import { makeShop } from './helpers/shop';

const bad = async (cls: any, o: any) => (await validate(plainToInstance(cls, o) as any, { whitelist: true, forbidNonWhitelisted: true })).map(e => e.property);
const id = new Types.ObjectId().toHexString();

describe('bank transfer and cheque', () => {
  it('are accepted wherever a customer pays, with a number', async () => {
    expect(await bad(FinalizeDto, { payments: [{ mode: 'BANK', amountPaise: 100, ref: 'CHQ 000123' }, { mode: 'CASH', amountPaise: 1 }] })).toEqual([]); expect((await bad(FinalizeDto, { payments: [{ mode: 'CHEQUE', amountPaise: 100 }] })).length).toBe(1);
    expect(await bad(DuePaymentDto, { branchId: id, amountPaise: 1, mode: 'BANK' })).toEqual([]); expect(await bad(PayDto, { amountPaise: 1, mode: 'BANK', ref: 'x' })).toEqual([]); expect(payModeLabel('BANK')).toBe('Bank / cheque');
  });
  it('reach the day book, and so does an advance that is paid back', async () => {
    const s = await makeShop(), { DayBookService } = await import('../src/modules/daybook/daybook.service'), none: any = new Fake(), branches: any = { findOne: async () => ({ name: 'Main' }), assertAllExist: async () => undefined };
    const invoices = new Fake(); await invoices.create({ status: 'FINAL', type: 'SALE', number: 'B-1', branchId: new Types.ObjectId(s.ids.A), customerId: new Types.ObjectId(s.ids.CUST), finalizedAt: new Date(), payments: [{ mode: 'BANK', amountPaise: 900_000, ref: 'CHQ 1' }] });
    await s.services.accounts.receiveAdvance(s.ids.CUST, { branchId: s.ids.A, amountPaise: 100_000, mode: 'BANK' }, s.user); expect(await bad(AdvanceRefundDto, { branchId: s.ids.A, amountPaise: 1, mode: 'CASH', reason: 'not needed' })).toEqual([]);
    await s.services.accounts.refundAdvance(s.ids.CUST, { branchId: s.ids.A, amountPaise: 40_000, mode: 'CASH', reason: 'not needed' }, s.user);
    await s.services.accounts.refundAdvance(s.ids.CUST, { amountPaise: 5_000, mode: 'CASH', reason: 'old app' }, { ...s.user, role: 'OWNER', branchIds: [s.ids.A] });         // an owner of one branch: that one
    const book = new DayBookService(invoices as any, s.db.ledger as any, none, none, none, none, none, none, none, none, {} as any, branches, s.conn), rows = await book.entries([new Types.ObjectId(s.ids.A)], new Date(Date.now() - 3_600_000), new Date(Date.now() + 3_600_000));
    expect(rows.map(r => [r.source, r.mode, r.direction, r.amountPaise]).sort()).toEqual([['ADVANCE_RECEIPT', 'BANK', 'IN', 100_000], ['ADVANCE_REFUND', 'CASH', 'OUT', 40_000], ['ADVANCE_REFUND', 'CASH', 'OUT', 5_000], ['SALE', 'BANK', 'IN', 900_000]]);
  });
});

describe('GSTIN of a customer', () => {
  it('finds typing mistakes and another person\'s PAN', () => {
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V'); expect(gstinProblem('27AAPFU0939F1ZV')).toBeNull(); expect(gstinProblem('27AAPFU0993F1ZV')).toContain('typing mistake'); expect(gstinProblem('27AAPFU0939F1Z')).toContain('15 characters');
    expect(gstinProblem('27AAPFU0939F1ZV', 'AAPFU0939F')).toBeNull(); expect(gstinProblem('27AAPFU0939F1ZV', 'ABCDE1234F')).toContain('another PAN');
  });
  it('is optional, stored in capitals, checked on every way in, and an existing one is never replaced', async () => {
    const c = { name: 'Traders', mobile: '9811111111' }; expect(await bad(CreateCustomerDto, { ...c, gstin: '27 aapfu0939f1zv' })).toEqual([]); expect(await bad(CreateCustomerDto, { ...c, gstin: '27AAPFU' })).toEqual(['gstin']); expect(await bad(CreateCustomerDto, { ...c, gstin: '' })).toEqual([]);
    const col = new Fake(), svc: any = new CustomersService(col as any); await expect(svc.create({ ...c, gstin: '27AAPFU0993F1ZV' }, id)).rejects.toThrow('typing mistake'); await svc.create(c, id); (col as any).findByIdAndUpdate = async (_i: any, u: any) => { Object.assign(col.docs[0], u.$set); return col.docs[0]; };
    const cid = String(col.docs[0]._id); await svc.update(cid, { pan: 'ABCDE1234F' }); await expect(svc.update(cid, { gstin: '27AAPFU0939F1ZV' })).rejects.toThrow('another PAN'); await svc.update(cid, { pan: null }); await svc.update(cid, { gstin: '27AAPFU0939F1ZV' }); await expect(svc.update(cid, { pan: 'ABCDE1234F' })).rejects.toThrow('another PAN');
    delete col.docs[0].gstin; await svc.upsertByMobile({ ...c, gstin: '27AAPFU0939F1ZV' }, id); expect(col.docs[0].gstin).toBe('27AAPFU0939F1ZV'); await svc.upsertByMobile({ ...c, gstin: '20ABCDE1234F1Z5' }, id); expect(col.docs[0].gstin).toBe('27AAPFU0939F1ZV');
    expect((buildOfflineSalePayload({ branchId: 'b', customer: { ...c, gstin: '27AAPFU0939F1ZV', isNew: true }, lines: [], taxMode: 'GST', payments: [], payablePaise: 0, offlineAt: '', provisionalNo: '' }) as any).customer).toEqual({ ...c, gstin: '27AAPFU0939F1ZV' });
  });
  it('prints on GST bills, not on a bill of supply', () => {
    const doc = (taxMode: string, paper: any) => JSON.stringify(buildInvoiceDoc({ document: { number: '1', type: 'SALE', status: 'FINAL', date: new Date(), taxMode }, branch: { name: 'A' }, customer: { name: 'Traders', gstin: '27AAPFU0939F1ZV' }, items: [], gst: { ratePct: 3, cgst: 0, sgst: 0, total: 0 }, taxable: 0, netPayable: 0 }, { symbol: '₹', font: 'x', paper }));
    for (const p of ['A4', 'A5', '80MM']) { expect(doc('GST', p)).toContain('GSTIN: 27AAPFU0939F1ZV'); expect(doc('NON_GST', p)).not.toContain('27AAPFU'); }
  });
});

describe('UPI QR', () => {
  it('holds the shop\'s ID and the exact amount', () => {
    expect(upiLink({ id: 'ajayjewellers@okaxis', name: 'Ajay Jewellers & Sons' }, 7_725_050, 'Bill for Anita')).toBe('upi://pay?pa=ajayjewellers@okaxis&pn=Ajay%20Jewellers%20%26%20Sons&am=77250.50&cu=INR&tn=Bill%20for%20Anita');
    expect(upiLink({ id: 'a.b-1@ybl' })).toBe('upi://pay?pa=a.b-1@ybl&cu=INR');
  });
  it('takes only a real UPI ID', async () => {
    for (const ok of ['ajay@upi', '9811111111@ybl', 'ajay.jewellers-1@okhdfcbank', null, '']) expect([ok, await bad(UpiDto, { id: ok })]).toEqual([ok, []]);
    for (const no of ['ajay', 'ajay@', '@upi', 'ajay jewellers@upi', 'https://x.y/@upi']) expect([no, await bad(UpiDto, { id: no })]).toEqual([no, ['id']]);
  });
});

describe('today\'s rate', () => {
  const at = (s: string) => new Date(s);
  it('is old when it was set before today in India', () => {
    const rates = { GOLD_22K: { SALE: { at: at('2026-12-22T18:40:00Z'), ratePerGramPaise: 1 } }, GOLD_18K: { SALE: { at: '2026-12-22T18:20:00.000Z', ratePerGramPaise: 1 } }, GOLD_24K: { SALE: null }, SILVER: undefined };      // 00:10 on the 23rd and 23:50 on the 22nd
    expect(ratesNotSetToday(rates, at('2026-12-23T04:00:00Z'))).toEqual([{ key: 'GOLD_18K', label: 'Gold 18K', day: '2026-12-22' }]); expect(ratesNotSetToday(rates, at('2026-12-23T04:00:00Z'), ['GOLD_22K'])).toEqual([]); expect(ratesNotSetToday(null)).toEqual([]);
  });
  let docs: any[], svc: RatesService; const A = new Types.ObjectId().toHexString(), now = at('2026-12-23T04:00:00Z');
  beforeEach(() => {
    docs = []; const ok = (d: any, f: any) => Object.entries(f).every(([k, v]) => (v === null ? !d[k] : v === undefined ? d[k] === undefined : String(d[k]) === String(v)));
    const model: any = { findOne: (f: any) => ({ sort: () => ({ session: () => ({ lean: async () => docs.filter(d => ok(d, f)).sort((a, b) => +b.at - +a.at)[0] ?? null }) }) }), create: async (d: any) => { docs.push({ _id: new Types.ObjectId(), at: now, ...d }); } };
    svc = new RatesService(model, { assertAllExist: async () => undefined } as any);
    const put = (karat: number | undefined, kind: string, ratePerGramPaise: number, day: string, extra: any = {}) => docs.push({ _id: new Types.ObjectId(), metal: karat ? 'GOLD' : 'SILVER', karat, kind, ratePerGramPaise, at: at(day), ...extra });
    put(22, 'SALE', 1_250_000, '2026-12-21T05:00:00Z'); put(18, 'SALE', 1_010_000, '2026-12-23T03:00:00Z'); put(22, 'EXCHANGE', 1_200_000, '2026-12-20T05:00:00Z'); put(undefined, 'SALE', 15_000, '2026-12-22T05:00:00Z'); put(22, 'SALE', 1_260_000, '2026-12-21T06:00:00Z', { branchId: A });
  });
  it('"the same today" dates the old rates again, once, and leaves the values alone', async () => {
    expect((await svc.sameToday(null, id, now)).saved).toEqual([{ grade: 'GOLD_22K', kind: 'SALE', ratePerGramPaise: 1_250_000 }, { grade: 'GOLD_22K', kind: 'EXCHANGE', ratePerGramPaise: 1_200_000 }, { grade: 'SILVER', kind: 'SALE', ratePerGramPaise: 15_000 }]); expect((await svc.sameToday(null, id, now)).saved).toEqual([]);
    expect(ratesNotSetToday(await svc.current() as any, now)).toEqual([]); expect(ratesNotSetToday(await svc.current(A) as any, now)).toEqual([{ key: 'GOLD_22K', label: 'Gold 22K', day: '2026-12-21' }]);       // the branch's own rate is the branch's business
    expect((await svc.sameToday(A, id, now)).saved).toEqual([{ grade: 'GOLD_22K', kind: 'SALE', ratePerGramPaise: 1_260_000 }]); expect(ratesNotSetToday(await svc.current(A) as any, now)).toEqual([]); expect([String(docs.at(-1).branchId), docs.at(-1).reason]).toEqual([A, 'Unchanged today']);
  });
});

it('the ₹ sign has a font of its own, with its licence, so it prints without fonts on the server', () => {
  for (const f of ['FiraSans-Regular.ttf', 'FiraSans-Bold.ttf', 'FiraSans-LICENSE.txt']) expect(existsSync(join(__dirname, '../assets/fonts', f))).toBe(true);
});
