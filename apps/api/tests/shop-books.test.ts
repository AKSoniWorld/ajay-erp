import { beforeEach, describe, expect, it } from '@jest/globals';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { AuthUser, PAN_REGEX, buildOfflineSalePayload } from '@ajay/shared';
import { CustomersService } from '../src/modules/customers/customers.service';
import { CreateCustomerDto, UpdateCustomerDto } from '../src/modules/customers/dto/customer.dto';
import { redact } from '../src/modules/audit/audit.service';
import { DayBookService, dayStart, istDay, nextDay } from '../src/modules/daybook/daybook.service';
import { buildInvoiceDoc, buildReceiptDoc } from '../src/modules/print/docs';
import { Fake } from './helpers/fake-collection';
import { Shop, makeShop } from './helpers/shop';

let s: Shop, owner: AuthUser;
beforeEach(async () => { s = await makeShop(); owner = { ...s.user, role: 'OWNER' }; });
const today = istDay(), yesterday = istDay(new Date(Date.now() - 86_400_000));

describe('day book', () => {
  let closes: Fake, book: DayBookService;
  beforeEach(() => {
    closes = new Fake(); const none: any = new Fake(), numbering: any = { next: async () => `EX-${s.db.cash.docs.length + 1}` }, branches: any = { findOne: async () => ({ name: 'Main' }), list: async () => [{ _id: new Types.ObjectId(s.ids.A), name: 'Main' }] };
    book = new DayBookService(none, none, s.db.dairyPayments as any, s.db.supplierLedger as any, s.db.suppliers as any, none, none, s.db.cash as any, new Fake() as any, closes as any, numbering, branches, s.conn);
  });
  const expense = (day: string, u: AuthUser, o: any = {}) => book.createEntry({ branchId: s.ids.A, day, kind: 'EXPENSE', mode: 'CASH', amountPaise: 50_000, category: 'Tea', ...o }, u);
  it('bank payments to suppliers and by bank for the shop are in the book, but not in the cash of the drawer', async () => {
    for (const mode of ['CASH', 'UPI', 'BANK']) await s.services.suppliers.pay(s.ids.SUP, { branchId: s.ids.A, amountPaise: 1_000_000, mode }, s.user);
    await expense(today, owner, { mode: 'BANK', amountPaise: 700_000, category: 'Rent' });
    const rows = await book.entries([new Types.ObjectId(s.ids.A)], dayStart(today), nextDay(today)); expect(rows.map(r => [r.source, r.mode, r.amountPaise]).sort()).toEqual([['EXPENSE', 'BANK', 700_000], ['SUPPLIER', 'BANK', 1_000_000], ['SUPPLIER', 'CASH', 1_000_000], ['SUPPLIER', 'UPI', 1_000_000]]);
    const r = await book.cashReport(owner, s.ids.A, today); expect(r.expectedClosingPaise).toBe(-1_000_000); expect(r.digital).toMatchObject({ upiOutPaise: 1_000_000, bankOutPaise: 1_700_000, bankInPaise: 0 });
    expect(JSON.stringify(book.cashReportAsReport(r))).toContain('Bank received / paid'); expect((await book.dayBook(owner, { from: today, to: today, mode: 'BANK' })).totals).toMatchObject({ outPaise: 1_700_000 });
  });
  it('a closed day takes no entry from the owner; the admin can add one and the day shows that it changed', async () => {
    await expense(yesterday, owner); await book.closeDay({ branchId: s.ids.A, day: yesterday, countedPaise: 0 }, owner); expect((await book.cashReport(owner, s.ids.A, yesterday)).close).toMatchObject({ expectedPaise: -50_000, changedPaise: 0 });
    await expect(expense(yesterday, owner)).rejects.toThrow('already closed'); await expect(expense(today, owner)).resolves.toBeTruthy(); expect(s.db.cash.docs).toHaveLength(2);
    await expense(yesterday, { ...owner, role: 'ADMIN' }); expect((await book.cashReport(owner, s.ids.A, yesterday)).close).toMatchObject({ expectedPaise: -50_000, changedPaise: -50_000 });
    await book.closeDay({ branchId: s.ids.A, day: yesterday, countedPaise: 0 }, owner); expect((await book.cashReport(owner, s.ids.A, yesterday)).close).toMatchObject({ expectedPaise: -100_000, changedPaise: 0 });
  });
  it('an entry saved before the day was closed can still be asked for again after a lost answer', async () => {
    const requestId = randomUUID(), e: any = await expense(yesterday, owner, { requestId }); await book.closeDay({ branchId: s.ids.A, day: yesterday, countedPaise: 0 }, owner);
    expect((await expense(yesterday, owner, { requestId }) as any).voucherNo).toBe(e.voucherNo); expect(s.db.cash.docs).toHaveLength(1);
  });
  it('a dairy instalment taken offline counts for the day it was taken, once', async () => {
    const at = new Date(`${yesterday}T12:00:00+05:30`), dto = { amountPaise: 100_000, mode: 'CASH' as const, requestId: randomUUID() }; Object.assign(s.db.schemes.docs[0], { paidPaise: 0, balancePaise: 0 });
    for (let n = 0; n < 2; n++) await s.services.dairy.collect(s.ids.SCHEME, dto, s.user, { at, provisionalNo: 'OFF-7' });
    expect(s.db.dairyPayments.docs).toHaveLength(1); expect(s.db.dairyPayments.docs[0]).toMatchObject({ provisionalNo: 'OFF-7', at });
    expect((await book.entries([new Types.ObjectId(s.ids.A)], dayStart(yesterday), nextDay(yesterday))).map(r => r.source)).toEqual(['DAIRY']);
  });
});

describe('PAN of a customer', () => {
  const read = async (cls: any, o: any) => { const i: any = plainToInstance(cls, o); return { i, errors: (await validate(i, { whitelist: true, forbidNonWhitelisted: true })).map(e => e.property) }; };
  it('is optional, checked, stored in capitals, and can be removed', async () => {
    const c = { name: 'Anita', mobile: '9811111111' }; expect((await read(CreateCustomerDto, c)).errors).toEqual([]);
    const ok = await read(CreateCustomerDto, { ...c, pan: ' abcde 1234f ' }); expect(ok.errors).toEqual([]); expect(ok.i.pan).toBe('ABCDE1234F'); expect(PAN_REGEX.test(ok.i.pan)).toBe(true);
    for (const pan of ['ABCD1234F', 'ABCDE12345', '1BCDE1234F', 'ABCDE1234FX']) expect((await read(CreateCustomerDto, { ...c, pan })).errors).toEqual(['pan']);
    for (const pan of ['', null]) { const r = await read(UpdateCustomerDto, { pan }); expect(r.errors).toEqual([]); expect(r.i.pan).toBeNull(); }
  });
  it('is hidden in the audit trail; a new offline customer brings it along; an existing one only gets a missing PAN', async () => {
    expect(redact({ name: 'Anita', pan: 'ABCDE1234F', panel: 1 })).toEqual({ name: 'Anita', pan: '[REDACTED]', panel: 1 });
    const pay: any = buildOfflineSalePayload({ branchId: 'b', customer: { name: 'New', mobile: '9822222222', pan: 'ABCDE1234F', isNew: true }, lines: [], taxMode: 'GST', payments: [], payablePaise: 0, offlineAt: '', provisionalNo: '' }); expect(pay.customer).toEqual({ name: 'New', mobile: '9822222222', pan: 'ABCDE1234F' });
    const col = new Fake(), svc = new CustomersService(col as any); await svc.upsertByMobile(pay.customer, s.user.id); await svc.upsertByMobile({ ...pay.customer, name: 'Other', pan: 'ZZZZZ9999Z' }, s.user.id); expect(col.docs).toHaveLength(1); expect(col.docs[0]).toMatchObject({ name: 'New', pan: 'ABCDE1234F' });
    delete col.docs[0].pan; await svc.upsertByMobile({ ...pay.customer, pan: 'ZZZZZ9999Z' }, s.user.id); expect(col.docs[0].pan).toBe('ZZZZZ9999Z');
  });
});

describe('80 mm thermal paper', () => {
  const view = (o: any = {}) => ({ document: { number: 'RNC1-2627-000001', type: 'SALE', status: 'FINAL', date: new Date('2026-12-23T06:00:00Z'), taxMode: 'GST' }, branch: { name: 'Ajay Jewellers', address: 'Main Road, Ranchi', gstin: '20ABCDE1234F1Z5', state: 'Jharkhand' },
    customer: { id: 'C1', name: 'Anita', mobile: '9811111111', pan: 'ABCDE1234F' }, items: [{ name: 'Gold Chain', sku: 'G-1', hsn: '7113', karat: 22, qty: 1, grossWeightMg: 10_500, netWeightMg: 10_000, ratePerGramPaise: 700_000, making: 500_000, makingType: 'PER_GRAM', makingValue: 50_000, huids: ['AB12CD'], amount: 7_500_000 }],
    jewelleryTotal: 7_000_000, makingTotal: 500_000, taxable: 7_500_000, gst: { ratePct: 3, cgst: 112_500, sgst: 112_500, total: 225_000 }, netPayable: 7_725_000, amountReceived: 7_725_000, ...o });
  const doc = (o: any = {}, p: any = '80MM') => buildInvoiceDoc(view(o), { symbol: 'Rs.', font: 'Helvetica', paper: p }) as any;
  it('is a narrow roll as long as the bill, with every fact that the A4 bill has', () => {
    const d = doc(), t = JSON.stringify(d); expect(d.pageSize).toEqual({ width: 227, height: 'auto' }); expect(d.footer).toBeUndefined();
    for (const x of ['TAX INVOICE', 'RNC1-2627-000001', 'GSTIN: 20ABCDE1234F1Z5', 'Place of supply: Jharkhand (20)', 'Anita', 'PAN: ABCDE1234F', 'Gold Chain', 'HSN 7113', '22K', 'Net 10.000 g', 'Rate 7,000/g', 'HUID: AB12CD', 'CGST @ 1.5%', 'SGST @ 1.5%', 'NET PAYABLE', 'Rs. 77,250', 'Rupees Seventy Seven Thousand']) expect(t).toContain(x);
    const a4 = JSON.stringify(doc({}, 'A4')); expect(a4).toContain('PAN: ABCDE1234F'); expect(JSON.stringify(doc({ customer: { name: 'Anita' } }))).not.toContain('PAN');
  });
  it('a bill of supply and a draft say so; receipts have the roll as well', () => {
    const n = JSON.stringify(doc({ document: { number: 'RNC1-BS-2627-000001', type: 'SALE', status: 'FINAL', date: new Date(), taxMode: 'NON_GST' }, gst: { ratePct: 0, cgst: 0, sgst: 0, total: 0 } })); expect(n).toContain('BILL OF SUPPLY'); expect(n).toContain('No GST has been charged'); expect(n).not.toContain('GSTIN');
    expect(JSON.stringify(buildInvoiceDoc(view(), { symbol: 'Rs.', font: 'Helvetica', paper: '80MM', draft: true }))).toContain('NOT A BILL');
    const r = buildReceiptDoc({ title: 'ADVANCE RECEIPT', receiptNo: 'AR-1', date: new Date(), branch: { name: 'Ajay Jewellers' }, customer: { name: 'Anita' }, rows: [['Payment mode', 'CASH']], amountPaise: 500_000 }, { symbol: 'Rs.', font: 'Helvetica', paper: '80MM' }) as any;
    expect(r.pageSize.width).toBe(227); expect(JSON.stringify(r)).toContain('Rs. 5,000.00');
  });
});
