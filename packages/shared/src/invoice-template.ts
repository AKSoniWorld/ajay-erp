/**
 * Invoice template: what an owner may change on the printed invoice — wording, logo, colours, which optional columns show, bank details.
 * What the law needs on a tax invoice is NOT here and cannot be switched off: the document title, GSTIN, invoice number and date,
 * customer name, HSN, the tax lines and the place of supply. The defaults reproduce the standard invoice exactly.
 */
export type FontScale = 'SMALL' | 'NORMAL' | 'LARGE';
export interface InvoiceTemplateConfig {
  shopName: string;                 // '' = the branch name
  tagline: string;                  // under the name, e.g. "Hallmarked gold & silver jewellery"
  extraHeaderLines: string[];       // up to 3 lines under the address
  subtitle: string;                 // small text under the document title, e.g. "Original for recipient"
  termsText: string;                // the paragraph before the signatures
  footerNote: string;               // last line, e.g. "Thank you! Visit again."
  bankDetails: string;              // printed when not empty
  signatureLeft: string;
  signatureRight: string;
  accentColor: string;              // title and rule colour
  tableHeaderFill: string;          // item table header background
  fontScale: FontScale;
  logo: string;                     // PNG/JPEG as a data URL, or ''
  logoPosition: 'LEFT' | 'RIGHT';
  columns: { karat: boolean; weights: 'BOTH' | 'NET' | 'NONE'; ratePerGram: boolean; making: boolean; qty: boolean; sku: boolean; makingNote: boolean };
  showQr: boolean;
  showAmountInWords: boolean;
  showPageNumbers: boolean;
  showCustomerId: boolean;
}

export const DEFAULT_TERMS = 'Certified that the particulars given above are true and correct. Goods once sold will be exchanged only as per shop policy. Subject to local jurisdiction.';
export const DEFAULT_INVOICE_TEMPLATE: InvoiceTemplateConfig = {
  shopName: '', tagline: '', extraHeaderLines: [], subtitle: '', termsText: DEFAULT_TERMS, footerNote: '', bankDetails: '', signatureLeft: 'Customer signature', signatureRight: 'Authorised signatory',
  accentColor: '#7a5c00', tableHeaderFill: '#efe6c8', fontScale: 'NORMAL', logo: '', logoPosition: 'LEFT',
  columns: { karat: true, weights: 'BOTH', ratePerGram: true, making: true, qty: true, sku: true, makingNote: true },
  showQr: true, showAmountInWords: true, showPageNumbers: true, showCustomerId: true,
};
export const TEMPLATE_LIMITS = { shopName: 80, tagline: 120, headerLine: 120, headerLines: 3, subtitle: 80, termsText: 700, footerNote: 160, bankDetails: 300, signature: 40, logoBytes: 250_000 };

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const colour = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);
const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/** Checks a logo: a small PNG or JPEG data URL whose bytes really are an image. Returns '' for none; throws a plain message when it is not acceptable. */
export function checkLogo(v: unknown): string {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw new Error('The logo must be an image');
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(v);
  if (!m) throw new Error('The logo must be a PNG or JPEG image');
  const b64 = m[2], size = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (size > TEMPLATE_LIMITS.logoBytes) throw new Error(`The logo is too large (${Math.round(size / 1024)} KB). Use an image under ${Math.round(TEMPLATE_LIMITS.logoBytes / 1024)} KB`);
  // the first bytes of a real PNG / JPEG file, in base64
  if (m[1] === 'png' ? !b64.startsWith('iVBORw0KGgo') : !b64.startsWith('/9j/')) throw new Error('That file is not a real image');
  return v;
}

/** Turns whatever was submitted into a safe, complete template: unknown fields dropped, text trimmed and capped, colours checked, gaps filled from the defaults. */
export function sanitizeTemplate(input: any): InvoiceTemplateConfig {
  const d = DEFAULT_INVOICE_TEMPLATE, i = input && typeof input === 'object' ? input : {}, c = i.columns && typeof i.columns === 'object' ? i.columns : {};
  const L = TEMPLATE_LIMITS;
  return {
    shopName: clean(i.shopName, L.shopName), tagline: clean(i.tagline, L.tagline),
    extraHeaderLines: (Array.isArray(i.extraHeaderLines) ? i.extraHeaderLines : []).map((x: unknown) => clean(x, L.headerLine)).filter(Boolean).slice(0, L.headerLines),
    subtitle: clean(i.subtitle, L.subtitle),
    termsText: i.termsText === undefined ? d.termsText : clean(i.termsText, L.termsText),          // an empty string means "no terms paragraph"
    footerNote: clean(i.footerNote, L.footerNote), bankDetails: clean(i.bankDetails, L.bankDetails),
    signatureLeft: i.signatureLeft === undefined ? d.signatureLeft : clean(i.signatureLeft, L.signature), signatureRight: i.signatureRight === undefined ? d.signatureRight : clean(i.signatureRight, L.signature),
    accentColor: colour(i.accentColor, d.accentColor), tableHeaderFill: colour(i.tableHeaderFill, d.tableHeaderFill),
    fontScale: pick(i.fontScale, ['SMALL', 'NORMAL', 'LARGE'] as const, d.fontScale), logo: checkLogo(i.logo), logoPosition: pick(i.logoPosition, ['LEFT', 'RIGHT'] as const, d.logoPosition),
    columns: { karat: flag(c.karat, true), weights: pick(c.weights, ['BOTH', 'NET', 'NONE'] as const, 'BOTH'), ratePerGram: flag(c.ratePerGram, true), making: flag(c.making, true), qty: flag(c.qty, true), sku: flag(c.sku, true), makingNote: flag(c.makingNote, true) },
    showQr: flag(i.showQr, true), showAmountInWords: flag(i.showAmountInWords, true), showPageNumbers: flag(i.showPageNumbers, true), showCustomerId: flag(i.showCustomerId, true),
  };
}
