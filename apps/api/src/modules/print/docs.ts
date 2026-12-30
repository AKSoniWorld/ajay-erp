import { amountInWords } from '../../common/utils/money';
import { DEFAULT_INVOICE_TEMPLATE, InvoiceTemplateConfig, Paper, sanitizeTemplate } from '@ajay/shared';
import { STATE_CODES } from './state-codes';

export type { Paper };
export interface DocOpts { symbol: string; font: string; draft?: boolean; paper?: Paper; template?: Partial<InvoiceTemplateConfig> }
/** Printable width in points (A4 = 595pt, A5 = 420pt wide, i.e. half of A4) and page margins. */
const LAYOUT = { A4: { width: 539, margins: [28, 28, 28, 44] }, A5: { width: 375, margins: [22, 22, 22, 38] } } as const;

/** Thermal roll: 80 mm wide with about 72 mm printable, as long as the bill needs. */
const ROLL = { width: 227, text: 203 };
const rollPage = (o: DocOpts, scale = 1) => ({ pageSize: { width: ROLL.width, height: 'auto' }, pageMargins: [12, 10, 12, 14], defaultStyle: { font: o.font, fontSize: 8 * scale }, styles });

/** ₹ 1,23,456.00 — symbol is "₹" when the embedded font has it, otherwise "Rs.". */
export const inr = (paise: number, symbol: string) =>
  `${paise < 0 ? '-' : ''}${symbol} ${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateStr = (d: any) => new Date(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
const grams = (mg?: number) => (mg === undefined || mg === null ? '' : (mg / 1000).toFixed(3));
const gradeOf = (i: any) => (i.karat ? `${i.karat}K` : i.purityPct !== undefined ? `${i.purityPct}%` : '');
const th = (text: string, alignment = 'left') => ({ text, style: 'th', alignment });
/** Rate per gram: whole rupees show no decimals, otherwise two (e.g. 7,001.23). */
const ratePg = (paise?: number) => (paise === undefined || paise === null ? '' : (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 }));
/** How the making charge was worked out, shown under the item name. */
const makingNote = (i: any) => {
  if (!i.makingType || i.makingValue === undefined) return '';
  const v = i.makingType === 'PERCENT' ? `${(i.makingValue / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}% of metal value`
    : i.makingType === 'PER_GRAM' ? `Rs. ${ratePg(i.makingValue)}/g` : 'fixed';
  return `Making: ${v}`;
};
const compactLines = { hLineWidth: (i: number, node: any) => (i === 0 || i === node.table.body.length ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => '#bbbbbb',
  paddingLeft: () => 2, paddingRight: () => 2, paddingTop: () => 2, paddingBottom: () => 2 };
const row = (label: string, value: string, extra: object = {}) =>
  [{ text: label, alignment: 'right', ...extra }, { text: value, alignment: 'right', ...extra }];

const styles = {
  h1: { fontSize: 14, bold: true }, title: { fontSize: 13, bold: true, color: '#7a5c00' },
  th: { bold: true, fillColor: '#efe6c8', fontSize: 8 }, small: { fontSize: 8, color: '#444' },
};

/**
 * A4 GST invoice / credit note. Input is the whitelisted customer view ONLY (pos customerView),
 * so gross/less/net weight, purity and rate of OLD metal and dairy details can never appear here.
 */
export function buildInvoiceDoc(view: any, o: DocOpts) {
  const T = o.template ? sanitizeTemplate(o.template) : DEFAULT_INVOICE_TEMPLATE;      // what the owner chose to change; the defaults are today's invoice
  const roll = o.paper === '80MM', paper = o.paper === 'A5' ? 'A5' : 'A4', L = LAYOUT[paper], small = paper === 'A5';
  const invoiceInr = (paise: number) => {
    const rupees = Math.round(Math.abs(paise) / 100);
    return `${paise < 0 && rupees > 0 ? '-' : ''}${o.symbol} ${rupees.toLocaleString('en-IN')}`;      // no "-Rs. 0" for a round-off under 50 paise
  };
  const m = (p: number) => invoiceInr(p);
  const doc = view.document, br = view.branch, cu = view.customer;
  const shop = T.shopName || br.name;
  const isCN = doc.type === 'CREDIT_NOTE';
  const nonGst = doc.taxMode === 'NON_GST';   // bill of supply: no GST charged
  const title = doc.status === 'DRAFT' ? (nonGst ? 'DRAFT BILL OF SUPPLY' : 'DRAFT INVOICE')
    : isCN ? (nonGst ? 'CREDIT NOTE (BILL OF SUPPLY)' : 'CREDIT NOTE') : nonGst ? 'BILL OF SUPPLY' : 'TAX INVOICE';
  const items: any[] = view.items;
  const taxableBeforeDiscount = view.taxableBeforeDiscount ?? items.reduce((s, i) => s + i.amount, 0);
  const discountPaise = view.discountPaise ?? 0;
  const discountDisplayPaise = view.discountAppliedPaise ?? discountPaise;
  const taxable = view.taxable ?? (taxableBeforeDiscount - (view.discountTaxablePaise ?? discountPaise));
  const half = String(view.gst.ratePct / 2);
  const code = STATE_CODES[br.state ?? ''] ?? '';
  const scale = T.fontScale === 'SMALL' ? 0.9 : T.fontScale === 'LARGE' ? 1.12 : 1;
  const st = { ...styles, title: { ...styles.title, color: T.accentColor }, th: { ...styles.th, fillColor: T.tableHeaderFill } };

  const totals: any[] = [
    ...(view.jewelleryTotal !== undefined ? [row('Jewellery value', m(view.jewelleryTotal)), row('Making charges', m(view.makingTotal ?? 0))] : []),
    row('Taxable value', m(taxableBeforeDiscount)),
    ...(discountDisplayPaise ? [row(nonGst ? 'Less: Discount' : 'Less: Discount (incl. GST)', m(-discountDisplayPaise))] : []),
    ...(discountDisplayPaise ? [row('Taxable after discount', m(taxable), { bold: true })] : []),
    ...(nonGst ? [
      row('Total', m(taxable), { bold: true }),
    ] : [
      row(`CGST @ ${half}%`, m(view.gst.cgst)),
      row(`SGST @ ${half}%`, m(view.gst.sgst)),
      row('Invoice value', m(taxable + view.gst.total), { bold: true }),
    ]),
  ];
  if (view.oldGoldExchange) totals.push(row('Less: Old Gold Exchange', m(-view.oldGoldExchange)));
  if (view.oldSilverExchange) totals.push(row('Less: Old Silver Exchange', m(-view.oldSilverExchange)));
  if (view.oldGoldFineWeightMg) totals.push(row('Old Gold Jama (fine weight)', `${grams(view.oldGoldFineWeightMg)} g`, { italics: true }));
  if (view.oldSilverFineWeightMg) totals.push(row('Old Silver Jama (fine weight)', `${grams(view.oldSilverFineWeightMg)} g`, { italics: true }));
  if (view.dairyAdjustment) totals.push(row('Less: Dairy Adjustment', m(-view.dairyAdjustment)));
  if (view.metalAccountAdjustment) totals.push(row(`Less: Metal from your account${view.metalAccountFineMg ? ` (${grams(view.metalAccountFineMg)} g fine gold)` : ''}`, m(-view.metalAccountAdjustment)));
  if (view.loyaltyAdjustment) totals.push(row(`Less: Loyalty points${view.loyaltyRedeemedPoints ? ` (${view.loyaltyRedeemedPoints})` : ''}`, m(-view.loyaltyAdjustment)));
  // gold entitlement used: weight and purity, valued at this bill's rate for that purity
  for (const g of view.goldRedemptions ?? []) totals.push(row(`Less: Gold entitlement ${(g.goldMg / 1000).toFixed(3)} g ${g.karat}K @ ${ratePg(g.invoiceRatePaise)}/g`, m(-g.valuePaise)));
  if (view.roundOff) totals.push(row('Round off', m(view.roundOff)));
  const back = view.returnSettlement;                          // credit note: how the value was given back
  totals.push(row(back ? 'VALUE RETURNED' : isCN ? 'REFUND DUE' : 'NET PAYABLE', m(back ? Math.abs(view.netPayable) : view.netPayable), { bold: true, fontSize: 11 }));
  if (back?.refundPaise) totals.push(row('Paid back', m(back.refundPaise)));
  if (back?.advancePaise) totals.push(row('Kept as your advance', m(back.advancePaise)));
  if (back?.duePaise) totals.push(row('Taken off your due', m(back.duePaise)));
  if (back?.points) totals.push(row(`Loyalty points returned (${back.points})`, m(back.pointsValuePaise)));
  if (view.advanceAdjusted) totals.push(row('Advance adjusted', m(view.advanceAdjusted)));
  if (view.amountReceived) totals.push(row('Amount received', m(view.amountReceived)));
  if (view.balanceDue) totals.push(row('Balance due', m(view.balanceDue), { bold: true }));

  const beside = (image: string | undefined, text: any) => (image ? { columns: [{ width: small ? 34 : 48, image, fit: small ? [32, 32] : [46, 46] }, { width: '*', ...text }], columnGap: 3 } : text);
  // item table: the legally needed columns (#, description, HSN, amount) always; the others as the template says
  const R = (text: string) => ({ text, alignment: 'right' });
  type Col = { head: any; w: number | string; cell: (i: any, n: number) => any };
  const gross: Col = { head: th(small ? 'Gross' : 'Gross g', 'right'), w: small ? 32 : 40, cell: i => R(grams(i.grossWeightMg)) };
  const net: Col = { head: th(small ? 'Net' : 'Net g', 'right'), w: small ? 28 : 40, cell: i => R(grams(i.netWeightMg)) };
  const cols: Col[] = [
    { head: th('#'), w: small ? 10 : 16, cell: (_i, n) => String(n + 1) },
    { head: th('Description'), w: '*', cell: i => beside(i.image, { stack: [{ text: i.name, bold: true }, ...(T.columns.sku ? [{ text: i.sku, style: 'small' }] : []), ...(T.columns.makingNote && makingNote(i) ? [{ text: makingNote(i), style: 'small' }] : []),
      ...(i.diamond?.summary ? [{ text: `Stones: ${i.diamond.summary}`, style: 'small' }] : []),
      ...(i.huids?.length ? [{ text: `HUID: ${i.huids.join(', ')}`, style: 'small', bold: true }] : [])] }) },
    { head: th('HSN'), w: small ? 26 : 36, cell: i => i.hsn ?? '' },
    ...(T.columns.karat ? [{ head: th('Karat'), w: small ? 24 : 28, cell: (i: any) => gradeOf(i) }] : []),
    ...(T.columns.weights === 'BOTH' ? [gross, net] : T.columns.weights === 'NET' ? [net] : []),
    ...(T.columns.ratePerGram ? [{ head: th('Rate/g', 'right'), w: small ? 34 : 50, cell: (i: any) => R(ratePg(i.ratePerGramPaise)) }] : []),
    ...(T.columns.making ? [{ head: th('Making', 'right'), w: small ? 32 : 50, cell: (i: any) => R(i.making !== undefined ? ratePg(Math.round(i.making / 100) * 100) : '') }] : []),
    ...(T.columns.qty ? [{ head: th('Qty', 'right'), w: small ? 16 : 20, cell: (i: any) => R(String(i.qty ?? 1)) }] : []),
    { head: th('Amount', 'right'), w: small ? 46 : 62, cell: i => R(m(i.amount)) },
  ];
  const logo = T.logo ? { image: T.logo, fit: small ? [44, 44] : [60, 60] } : undefined;

  if (roll) {                                                   // the same facts in one narrow column; black only, because the paper is thermal
    const C = (text: string, extra: object = {}) => ({ text, alignment: 'center', ...extra }), line = { canvas: [{ type: 'line', x1: 0, y1: 2, x2: ROLL.text, y2: 2, lineWidth: 0.7, dash: { length: 2 } }], margin: [0, 2, 0, 4] };
    const facts = (i: any) => [i.hsn && `HSN ${i.hsn}`, T.columns.karat && gradeOf(i), T.columns.weights === 'BOTH' && i.grossWeightMg ? `Gross ${grams(i.grossWeightMg)} g` : '', T.columns.weights !== 'NONE' && i.netWeightMg ? `Net ${grams(i.netWeightMg)} g` : '',
      T.columns.ratePerGram && i.ratePerGramPaise ? `Rate ${ratePg(i.ratePerGramPaise)}/g` : '', T.columns.making && i.making !== undefined ? `Making ${ratePg(Math.round(i.making / 100) * 100)}` : ''].filter(Boolean).join(' · ');
    return {
      ...rollPage(o, scale), info: { title: `${title} ${doc.number ?? ''}`.trim() },
      content: [
        ...(o.draft ? [C('DRAFT - NOT A BILL', { bold: true, fontSize: 11 * scale })] : []),
        C(shop, { bold: true, fontSize: 12 * scale }), ...(T.tagline ? [C(T.tagline)] : []), ...(br.address ? [C(br.address)] : []), ...T.extraHeaderLines.map(x => C(x)),
        ...(br.whatsappNumber ? [C(`Mobile: ${br.whatsappNumber}`)] : []), ...(!nonGst && br.gstin ? [C(`GSTIN: ${br.gstin}`, { bold: true })] : []),
        C(title, { bold: true, fontSize: 10 * scale, margin: [0, 4, 0, 0] }), ...(T.subtitle ? [C(T.subtitle)] : []), line,
        { text: `${isCN ? 'Credit note' : 'Invoice'} no: ${doc.number ?? '-'}`, bold: true }, { text: `Date: ${dateStr(doc.date)}` }, ...(doc.orderNo ? [{ text: `Order no: ${doc.orderNo}` }] : []),
        ...(nonGst ? [] : [{ text: `Place of supply: ${br.state ?? ''}${code ? ` (${code})` : ''}` }]), ...(doc.againstInvoice ? [{ text: `Against invoice: ${doc.againstInvoice}` }] : []),
        { text: `Billed to: ${cu?.name ?? 'Walk-in customer'}${cu?.mobile ? `, ${cu.mobile}` : ''}` }, ...(cu?.address ? [{ text: cu.address }] : []), ...(cu?.pan ? [{ text: `PAN: ${cu.pan}` }] : []), ...(cu?.gstin && !nonGst ? [{ text: `GSTIN: ${cu.gstin}` }] : []), line,
        ...items.map(i => ({ margin: [0, 0, 0, 4], columns: [{ width: '*', stack: [{ text: `${i.name}${(i.qty ?? 1) > 1 ? ` x ${i.qty}` : ''}`, bold: true }, ...(T.columns.sku ? [{ text: i.sku }] : []), { text: facts(i) },
          ...(T.columns.makingNote && makingNote(i) ? [{ text: makingNote(i) }] : []), ...(i.diamond?.summary ? [{ text: `Stones: ${i.diamond.summary}` }] : []), ...(i.huids?.length ? [{ text: `HUID: ${i.huids.join(', ')}`, bold: true }] : [])] },
          { width: 62 * scale, text: m(i.amount), alignment: 'right' }] })), line,
        { table: { widths: ['*', 'auto'], body: totals.map(([k, v]) => [{ ...k, alignment: 'left' }, v]) }, layout: 'noBorders' }, line,
        ...(T.showAmountInWords ? [{ text: amountInWords(view.netPayable) }] : []), ...(view.remarks ? [{ text: `Remarks: ${view.remarks}` }] : []),
        ...(nonGst ? [{ text: 'This is a bill of supply. No GST has been charged on this bill.', bold: true, margin: [0, 2, 0, 0] }] : []),
        ...(T.bankDetails ? [{ text: `Bank details: ${T.bankDetails}`, margin: [0, 3, 0, 0] }] : []), ...(T.termsText ? [{ text: T.termsText, margin: [0, 3, 0, 0] }] : []),
        ...(T.showQr ? [{ qr: doc.number ?? 'DRAFT', fit: 60, alignment: 'center', margin: [0, 6, 0, 0] }] : []), ...(T.footerNote ? [C(T.footerNote, { bold: true, margin: [0, 6, 0, 0] })] : []),
        { text: `For ${shop}`, alignment: 'right', bold: true, margin: [0, 8, 0, 0] }, { text: T.signatureRight, alignment: 'right', margin: [0, 16, 0, 0] },
      ],
    };
  }

  return {
    pageSize: paper, pageMargins: [...L.margins], defaultStyle: { font: o.font, fontSize: (small ? 7.5 : 9) * scale }, styles: st,
    info: { title: `${title} ${doc.number ?? ''}`.trim() },
    ...(o.draft && { watermark: { text: 'DRAFT', color: '#888888', opacity: 0.15, bold: true } }),
    content: [
      { columns: [
        ...(logo && T.logoPosition === 'LEFT' ? [{ width: 'auto', ...logo, margin: [0, 0, 8, 0] }] : []),
        { width: '*', stack: [
          { text: shop, style: 'h1' }, ...(T.tagline ? [{ text: T.tagline, italics: true, style: 'small' }] : []), { text: br.address ?? '' },
          ...T.extraHeaderLines.map(x => ({ text: x })),
          ...(br.whatsappNumber ? [{ text: `Mobile: ${br.whatsappNumber}` }] : []),
          ...(!nonGst && br.gstin ? [{ text: `GSTIN: ${br.gstin}`, bold: true }] : []),
          { text: `State: ${br.state ?? ''}${code ? ` (${code})` : ''}` }] },
        { width: 'auto', stack: [
          { text: title, style: 'title', alignment: 'right' },
          ...(T.subtitle ? [{ text: T.subtitle, style: 'small', alignment: 'right' }] : []),
          ...(T.showQr ? [{ qr: doc.number ?? 'DRAFT', fit: small ? 48 : 64, alignment: 'right', margin: [0, 4, 0, 0] }] : []),
          ...(logo && T.logoPosition === 'RIGHT' ? [{ ...logo, alignment: 'right', margin: [0, 4, 0, 0] }] : [])] },
      ] },
      { canvas: [{ type: 'line', x1: 0, y1: 4, x2: L.width, y2: 4, lineWidth: 0.7, lineColor: T.accentColor }], margin: [0, 2, 0, 6] },
      { columns: [
        { width: '*', stack: [
          { text: 'Billed to', style: 'small' },
          ...(T.showCustomerId && cu?.id ? [{ text: `Customer ID: ${cu.id}` }] : []),
          { text: cu?.name ?? 'Walk-in customer', bold: true },
          ...(cu?.mobile ? [{ text: `Mobile: ${cu.mobile}` }] : []),
          ...(cu?.address ? [{ text: cu.address }] : []),
          ...(cu?.pan ? [{ text: `PAN: ${cu.pan}` }] : []),
          ...(cu?.gstin && !nonGst ? [{ text: `GSTIN: ${cu.gstin}`, bold: true }] : [])] },
        { width: 'auto', stack: [
          { text: `${isCN ? 'Credit note' : 'Invoice'} no: ${doc.number ?? '-'}`, bold: true, alignment: 'right' },
          { text: `Date: ${dateStr(doc.date)}`, alignment: 'right' },
          ...(doc.orderNo ? [{ text: `Order no: ${doc.orderNo}`, alignment: 'right' }] : []),
          ...(nonGst ? [] : [{ text: `Place of supply: ${br.state ?? ''}${code ? ` (${code})` : ''}`, alignment: 'right' }]),
          ...(doc.againstInvoice ? [{ text: `Against invoice: ${doc.againstInvoice}`, alignment: 'right' }] : [])] },
      ], margin: [0, 0, 0, 8] },
      { table: { headerRows: 1, widths: cols.map(c => c.w), body: [cols.map(c => c.head), ...items.map((i, n) => cols.map(c => c.cell(i, n)))] }, layout: compactLines },
      { columns: [{ width: '*', text: '' }, { width: small ? 200 : 250, table: { widths: ['*', 'auto'], body: totals }, layout: 'noBorders' }], margin: [0, 8, 0, 6] },
      ...(T.showAmountInWords ? [{ text: `Amount in words: ${amountInWords(view.netPayable)}`, bold: true, margin: [0, 2, 0, 4] }] : []),
      ...(view.remarks ? [{ text: `Remarks: ${view.remarks}`, margin: [0, 0, 0, 4] }] : []),
      ...(nonGst ? [{ text: 'This is a bill of supply. No GST has been charged on this bill.', bold: true, margin: [0, 4, 0, 0] }] : []),
      ...(T.bankDetails ? [{ text: 'Bank details', style: 'small', bold: true, margin: [0, 6, 0, 0] }, { text: T.bankDetails, style: 'small' }] : []),
      ...(T.termsText ? [{ text: T.termsText, style: 'small', margin: [0, 6, 0, 18] }] : [{ text: '', margin: [0, 0, 0, 18] }]),
      { columns: [{ text: T.signatureLeft, style: 'small' }, { stack: [{ text: `For ${shop}`, alignment: 'right', bold: true }, { text: T.signatureRight, alignment: 'right', style: 'small', margin: [0, 22, 0, 0] }] }] },
      ...(T.footerNote ? [{ text: T.footerNote, alignment: 'center', bold: true, margin: [0, 14, 0, 0] }] : []),
    ],
    ...(T.showPageNumbers && { footer: (page: number, pages: number) => ({ text: `Page ${page} of ${pages}`, alignment: 'center', fontSize: 8, margin: [0, 12, 0, 0] }) }),
  };
}

export interface ReceiptData {
  title: string; receiptNo: string; numberLabel?: string; date: Date | string;       // numberLabel: 'Receipt no' unless something else is said
  branch: { name: string; address?: string; gstin?: string; receiptPaper?: Paper };
  customer: { name: string; mobile?: string };
  rows: [string, string][]; amountPaise?: number; amountLabel?: string;             // without an amount: a paper that is not about money
  partyLabel?: string;                                       // 'Received from' unless something else is said
  images?: string[];                                         // pictures of pledged jewellery or of an ordered design; not on the thermal roll
  note?: string;
}

/** Receipt (dairy collection, advance, due payment): A5 (half of A4) by default, A4 on request. Amounts only. */
export function buildReceiptDoc(r: ReceiptData, o: DocOpts) {
  const paper = o.paper === 'A4' ? 'A4' : 'A5', W = paper === 'A4' ? 539 : 364, who = `${r.partyLabel ?? 'Received from'}: ${r.customer.name}${r.customer.mobile ? ` (${r.customer.mobile})` : ''}`;
  if (o.paper === '80MM') {
    const line = { canvas: [{ type: 'line', x1: 0, y1: 2, x2: ROLL.text, y2: 2, lineWidth: 0.7, dash: { length: 2 } }], margin: [0, 2, 0, 4] }, C = (text: string, extra: object = {}) => ({ text, alignment: 'center', ...extra });
    return { ...rollPage(o), info: { title: `${r.title} ${r.receiptNo}` }, content: [
      C(r.branch.name, { bold: true, fontSize: 12 }), ...(r.branch.address ? [C(r.branch.address)] : []), ...(r.branch.gstin ? [C(`GSTIN: ${r.branch.gstin}`)] : []), C(r.title, { bold: true, fontSize: 10, margin: [0, 4, 0, 0] }), line,
      { text: `${r.numberLabel ?? 'Receipt no'}: ${r.receiptNo}`, bold: true }, { text: `Date: ${dateStr(r.date)}` }, { text: who }, line,
      { table: { widths: ['*', 'auto'], body: r.rows.map(([k, v]) => [k, { text: v, alignment: 'right' }]) }, layout: 'noBorders' }, line,
      ...(r.amountPaise === undefined ? [] : [{ text: `${r.amountLabel ?? 'Amount received'}: ${inr(r.amountPaise, o.symbol)}`, bold: true, fontSize: 10 }, { text: amountInWords(r.amountPaise) }]), ...(r.note ? [{ text: r.note, margin: [0, 4, 0, 0] }] : []),
      { text: `For ${r.branch.name}`, alignment: 'right', bold: true, margin: [0, 8, 0, 0] }, { text: 'Authorised signatory', alignment: 'right', margin: [0, 16, 0, 0] } ] };
  }
  const perRow = paper === 'A4' ? 5 : 4, size = Math.floor((W - (perRow - 1) * 6) / perRow), shown = r.images ?? [], pictures: any[] = [];
  for (let n = 0; n < shown.length; n += perRow) pictures.push({ unbreakable: true, margin: [0, 8, 0, 0], stack: [{ columns: shown.slice(n, n + perRow).map(image => ({ width: size, image, fit: [size, size] })), columnGap: 6 }] });
  return {
    pageSize: paper, pageMargins: [28, 28, 28, 28], defaultStyle: { font: o.font, fontSize: paper === 'A4' ? 11 : 10 }, styles,
    info: { title: `${r.title} ${r.receiptNo}` },
    content: [
      { text: r.branch.name, style: 'h1' }, { text: r.branch.address ?? '' },
      ...(r.branch.gstin ? [{ text: `GSTIN: ${r.branch.gstin}` }] : []),
      { canvas: [{ type: 'line', x1: 0, y1: 4, x2: W, y2: 4, lineWidth: 0.7 }], margin: [0, 2, 0, 8] },
      { text: r.title, style: 'title', margin: [0, 0, 0, 6] },
      { columns: [{ text: `${r.numberLabel ?? 'Receipt no'}: ${r.receiptNo}`, bold: true }, { text: `Date: ${dateStr(r.date)}`, alignment: 'right' }], margin: [0, 0, 0, 6] },
      { text: who, margin: [0, 0, 0, 8] },
      { table: { widths: ['*', 'auto'], body: r.rows.map(([k, v]) => [k, { text: v, alignment: 'right' }]) }, layout: 'lightHorizontalLines' },
      ...(r.amountPaise === undefined ? [] : [{ text: `${r.amountLabel ?? 'Amount received'}: ${inr(r.amountPaise, o.symbol)}`, bold: true, fontSize: 12, margin: [0, 10, 0, 2] },
        { text: amountInWords(r.amountPaise), style: 'small' }]),
      ...(r.note ? [{ text: r.note, style: 'small', margin: [0, 4, 0, 0] }] : []),
      ...pictures,
      { text: `For ${r.branch.name}`, alignment: 'right', bold: true, margin: [0, 28, 0, 0] },
      { text: 'Authorised signatory', alignment: 'right', style: 'small' },
    ],
  };
}
