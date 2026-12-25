import { beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { Types } from 'mongoose';
import { AuthUser, DEFAULT_INVOICE_TEMPLATE, checkLogo, sanitizeTemplate } from '@ajay/shared';
import { Fake } from './helpers/fake-collection';

let buildInvoiceDoc: any, calculate: any, toCustomerInvoice: any, TemplatesService: any;
beforeAll(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', MONGO_URI: 'mongodb://unused/test', JWT_ACCESS_SECRET: 'test-secret-test-secret' });
  ({ buildInvoiceDoc } = await import('../src/modules/print/docs'));
  ({ calculate, toCustomerInvoice } = await import('../src/engines/pricing.engine'));
  ({ TemplatesService } = await import('../src/modules/print/templates.service'));
});
// a real 1x1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('template safety', () => {
  it('an empty or broken input gives the standard invoice; unknown fields are dropped', () => {
    expect(sanitizeTemplate(undefined)).toEqual(DEFAULT_INVOICE_TEMPLATE); expect(sanitizeTemplate('nonsense')).toEqual(DEFAULT_INVOICE_TEMPLATE);
    expect(sanitizeTemplate({ evil: '<script>', columns: { hack: true } })).toEqual(DEFAULT_INVOICE_TEMPLATE);
  });
  it('text is trimmed and capped, colours must be #rrggbb, choices must be valid', () => {
    const t = sanitizeTemplate({ shopName: '  Ajay Jewellers  ', tagline: 'x'.repeat(500), extraHeaderLines: ['a', '', 'b', 'c', 'd'], accentColor: 'red', tableHeaderFill: '#ABCDEF', fontScale: 'HUGE', columns: { weights: 'LOTS', karat: false } });
    expect(t.shopName).toBe('Ajay Jewellers'); expect(t.tagline).toHaveLength(120); expect(t.extraHeaderLines).toEqual(['a', 'b', 'c']); expect(t.accentColor).toBe('#7a5c00'); expect(t.tableHeaderFill).toBe('#abcdef');
    expect(t.fontScale).toBe('NORMAL'); expect(t.columns).toMatchObject({ weights: 'BOTH', karat: false, qty: true });
  });
  it('an empty terms text means "no terms paragraph"; leaving it out keeps the standard wording', () => {
    expect(sanitizeTemplate({ termsText: '' }).termsText).toBe(''); expect(sanitizeTemplate({}).termsText).toContain('Certified that');
  });
  it('a logo must be a small, real PNG/JPEG', () => {
    expect(checkLogo(PNG)).toBe(PNG); expect(checkLogo('')).toBe('');
    expect(() => checkLogo('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toThrow('PNG or JPEG'); expect(() => checkLogo('data:image/png;base64,AAAAAAAA')).toThrow('not a real image');
    expect(() => checkLogo('http://evil.example/x.png')).toThrow('PNG or JPEG'); expect(() => checkLogo(`data:image/jpeg;base64,/9j/${'A'.repeat(400_000)}`)).toThrow('too large');
  });
});

describe('the printed invoice', () => {
  const lines = [{ name: 'Gold Chain', sku: 'G-000001', metalValue: 7_000_000, making: 500_000, hsn: '7113', qty: 1, karat: 22, grossMg: 10_500, netMg: 10_000, ratePerGramPaise: 700_000, makingType: 'PER_GRAM', makingValue: 50_000, huids: ['AB12CD'] }];
  const view = (taxMode = 'GST') => ({ ...toCustomerInvoice(calculate({ lines, gstRatePct: taxMode === 'NON_GST' ? 0 : undefined }), lines, { customer: 'Anita' }), document: { number: 'RNC1-2627-000001', type: 'SALE', status: 'FINAL', date: new Date('2026-10-26T06:00:00Z'), taxMode },
    branch: { name: 'Main Branch', address: 'Main Road', gstin: '20ABCDE1234F1Z5', state: 'Jharkhand' }, customer: { id: 'C-9', name: 'Anita', mobile: '9811111111' } });
  const render = (tpl?: any, v: any = view(), paper = 'A4') => JSON.stringify(buildInvoiceDoc(v, { symbol: 'Rs.', font: 'Roboto', paper, template: tpl }));

  it('with no template the invoice is the standard one', () => {
    const a = render(), b = render(DEFAULT_INVOICE_TEMPLATE); expect(a).toBe(b);
    expect(typeof buildInvoiceDoc(view(), { symbol: 'Rs.', font: 'Roboto', template: undefined }).footer).toBe('function');        // page numbers
    for (const s of ['TAX INVOICE', 'Rate/g', '"text":"Making"', 'Karat', 'Gross g', 'Net g', 'Qty', 'Certified that', 'Customer signature', 'Authorised signatory', 'Amount in words', 'Customer ID: C-9', 'HUID: AB12CD', 'GSTIN: 20ABCDE1234F1Z5']) expect(a).toContain(s);
  });
  it('the owner\'s wording, logo, colours and bank details appear', () => {
    const t = render({ shopName: 'Ajay Jewellers & Sons', tagline: 'Hallmarked gold', extraHeaderLines: ['Since 1965'], subtitle: 'Original for recipient', termsText: 'No returns after 7 days.', footerNote: 'Thank you! Visit again.',
      bankDetails: 'HDFC A/c 1234', signatureLeft: 'Received by', signatureRight: 'Proprietor', accentColor: '#aa0000', tableHeaderFill: '#ffeeee', logo: PNG });
    for (const s of ['Ajay Jewellers & Sons', 'Hallmarked gold', 'Since 1965', 'Original for recipient', 'No returns after 7 days.', 'Thank you! Visit again.', 'HDFC A/c 1234', 'Received by', 'Proprietor', '#aa0000', '#ffeeee', 'data:image/png']) expect(t).toContain(s);
    expect(t).not.toContain('Certified that'); expect(t).toContain('For Ajay Jewellers & Sons');
  });
  it('optional columns and blocks can be switched off; the legally needed parts cannot', () => {
    const t = render({ columns: { karat: false, weights: 'NET', ratePerGram: false, making: false, qty: false, sku: false, makingNote: false }, showQr: false, showAmountInWords: false, showPageNumbers: false, showCustomerId: false });
    expect(buildInvoiceDoc(view(), { symbol: 'Rs.', font: 'Roboto', template: { showPageNumbers: false } }).footer).toBeUndefined();
    for (const s of ['Karat', 'Gross', 'Rate/g', '"text":"Making"', '"text":"Qty"', 'Amount in words', 'Customer ID', '"qr"']) expect(t).not.toContain(s);
    for (const s of ['TAX INVOICE', 'HSN', '7113', 'Net', 'Description', 'Amount', 'CGST', 'SGST', 'GSTIN: 20ABCDE1234F1Z5', 'Place of supply', 'RNC1-2627-000001', 'Billed to', 'Anita', 'NET PAYABLE']) expect(t).toContain(s);
  });
  it('no template setting can change the document title or add GST to a bill of supply', () => {
    const t = render({ shopName: 'TAX INVOICE OF NOTHING', subtitle: 'x' }, view('NON_GST')); expect(t).toContain('BILL OF SUPPLY'); expect(t).not.toContain('CGST'); expect(t).toContain('No GST has been charged');
  });
  it('A5 uses fewer columns the same way, and a big font setting changes the text size', () => {
    expect(render({ columns: { weights: 'NONE' } }, view(), 'A5')).not.toContain('Gross'); expect(render({ fontScale: 'LARGE' })).toContain('"fontSize":10.08'); expect(render({ fontScale: 'SMALL' })).toContain('"fontSize":8.1');
  });
});

describe('who can change which template', () => {
  const A = new Types.ObjectId().toHexString(), B = new Types.ObjectId().toHexString();
  const admin: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Admin', role: 'ADMIN', branchIds: [] }, owner: AuthUser = { id: new Types.ObjectId().toHexString(), name: 'Owner', role: 'OWNER', branchIds: [A] };
  let model: Fake, svc: any;
  beforeEach(() => {
    model = new Fake(); const branches: any = { findOne: async () => ({ name: 'Main' }), list: async (u: AuthUser) => [{ _id: A, name: 'Main' }, { _id: B, name: 'Second' }].filter(b => u.role === 'ADMIN' || u.branchIds.includes(String(b._id))) };
    svc = new TemplatesService(model as any, branches, {} as any);
  });
  it('a branch uses its own template, else the shop-wide one, else the standard invoice', async () => {
    expect((await svc.resolve(A)).source).toBe('DEFAULT');
    await svc.save('GLOBAL', { footerNote: 'Shop-wide' }, admin); expect(await svc.resolve(A)).toMatchObject({ source: 'GLOBAL', config: { footerNote: 'Shop-wide' } });
    await svc.save(A, { footerNote: 'Main only' }, owner); expect(await svc.resolve(A)).toMatchObject({ source: 'BRANCH', config: { footerNote: 'Main only' } }); expect((await svc.resolve(B)).config.footerNote).toBe('Shop-wide');
    await svc.reset(A, owner); expect((await svc.resolve(A)).config.footerNote).toBe('Shop-wide');                         // owner reset goes back to the shop-wide one
  });
  it('an owner cannot change the shop-wide template or another branch; an admin can', async () => {
    await expect(svc.save('GLOBAL', {}, owner)).rejects.toThrow('Only an admin'); await expect(svc.save(B, {}, owner)).rejects.toThrow('Branch access denied');
    await expect(svc.get('GLOBAL', owner)).rejects.toThrow('Only an admin'); await expect(svc.save(B, { footerNote: 'x' }, admin)).resolves.toMatchObject({ version: 1 });
    await expect(svc.save('nonsense', {}, admin)).rejects.toThrow('Unknown template');
  });
  it('saving checks the content, keeps a version number and lists what each user may edit', async () => {
    await expect(svc.save(A, { logo: 'data:image/png;base64,AAAA' }, owner)).rejects.toThrow('not a real image');
    expect((await svc.save(A, { footerNote: 'v1' }, owner)).version).toBe(1); expect((await svc.save(A, { footerNote: 'v2' }, owner)).version).toBe(2);
    expect((await svc.list(owner)).map((r: any) => r.scope)).toEqual([A]); expect((await svc.list(admin)).map((r: any) => r.scope)).toEqual(['GLOBAL', A, B]); expect((await svc.list(admin))[1].customised).toBe(true);
  });
  it('a damaged saved template never stops printing', async () => {
    await model.create([{ scopeKey: A, config: { logo: 'data:image/png;base64,BROKEN' }, version: 1 }]); expect(await svc.resolve(A)).toMatchObject({ source: 'DEFAULT', config: DEFAULT_INVOICE_TEMPLATE });
  });
});
