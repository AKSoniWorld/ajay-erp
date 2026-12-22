import { Report } from '../reports/report.types';
import { GRAN_COLUMN, GRAN_NAME, Gran, periodLabel } from '../reports/periods';

/** Pure book-keeping maths. Money in paise, weights in mg. Nothing here touches the database. */
const IST = (d: Date) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 16).replace('T', ' ');
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
/** Credit notes are stored with negative totals, so plain addition already nets them off. */
const isGst = (i: any) => (i.taxMode ?? 'GST') === 'GST';

export function buildGstSummary(invoices: any[], purchases: any[], o: { gran: Gran; from: string; to: string }): Report {
  const by = new Map<string, any>();
  const row = (p: string) => { let r = by.get(p); if (!r) by.set(p, r = { period: p, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, outputPaise: 0, inputPaise: 0, payablePaise: 0, supplyPaise: 0 }); return r; };
  for (const i of invoices) {
    const r = row(periodLabel(i.finalizedAt, o.gran)), t = i.totals ?? {};
    if (!isGst(i)) { r.supplyPaise += t.taxable ?? 0; continue; }
    r.taxablePaise += t.taxable ?? 0; r.cgstPaise += t.cgst ?? 0; r.sgstPaise += t.sgst ?? 0; r.outputPaise += t.gst ?? 0;
  }
  for (const p of purchases) row(periodLabel(p.billDate, o.gran)).inputPaise += p.gstPaise ?? 0;
  const rows = [...by.values()].sort((a, b) => a.period.localeCompare(b.period)).map(r => ({ ...r, payablePaise: r.outputPaise - r.inputPaise }));
  const k = (key: string) => sum(rows.map(r => r[key]));
  return { title: `${GRAN_NAME[o.gran]} GST summary`, period: { from: o.from, to: o.to },
    columns: [{ key: 'period', label: GRAN_COLUMN[o.gran], type: 'text' }, { key: 'taxablePaise', label: 'Taxable sales (net of returns)', type: 'money' }, { key: 'cgstPaise', label: 'CGST', type: 'money' }, { key: 'sgstPaise', label: 'SGST', type: 'money' },
      { key: 'outputPaise', label: 'GST collected', type: 'money' }, { key: 'inputPaise', label: 'GST paid on purchases', type: 'money' }, { key: 'payablePaise', label: 'Collected less paid', type: 'money' }, { key: 'supplyPaise', label: 'Bills of supply (no GST)', type: 'money' }],
    rows, totals: { taxablePaise: k('taxablePaise'), cgstPaise: k('cgstPaise'), sgstPaise: k('sgstPaise'), outputPaise: k('outputPaise'), inputPaise: k('inputPaise'), payablePaise: k('payablePaise'), supplyPaise: k('supplyPaise') },
    meta: { note: 'A working statement for your accountant, not a filed return. Credit notes are subtracted. Input GST is what the supplier bills showed; claim only what the rules allow. IGST is not handled (all sales are treated as within the state).' } };
}

/** Each bill's taxable value and tax are shared over its lines by line value; the last line takes the rounding remainder so the parts always add up. */
export function buildHsnSummary(invoices: any[], o: { from: string; to: string }): Report {
  const by = new Map<string, any>();
  for (const i of invoices) {
    if (!isGst(i)) continue;
    const lines: any[] = i.lines ?? [], t = i.totals ?? {};
    if (!lines.length) continue;
    const weights = lines.map(l => Math.abs((l.metalValue ?? 0) + (l.stoneValue ?? 0) + (l.making ?? 0)));
    const total = sum(weights) || lines.length;
    let leftTax = t.taxable ?? 0, leftGst = t.gst ?? 0;
    lines.forEach((l, idx) => {
      const w = sum(weights) ? weights[idx] : 1, last = idx === lines.length - 1;
      const tax = last ? leftTax : Math.round((t.taxable ?? 0) * w / total), gst = last ? leftGst : Math.round((t.gst ?? 0) * w / total);
      leftTax -= tax; leftGst -= gst;
      const hsn = String(l.hsn ?? 'Unknown'), r = by.get(hsn) ?? { hsn, qty: 0, taxablePaise: 0, taxPaise: 0 };
      r.qty += i.type === 'CREDIT_NOTE' ? -(l.qty ?? 1) : (l.qty ?? 1); r.taxablePaise += tax; r.taxPaise += gst; by.set(hsn, r);
    });
  }
  const rows = [...by.values()].sort((a, b) => a.hsn.localeCompare(b.hsn));
  return { title: 'HSN summary', period: { from: o.from, to: o.to },
    columns: [{ key: 'hsn', label: 'HSN', type: 'text' }, { key: 'qty', label: 'Pieces', type: 'int' }, { key: 'taxablePaise', label: 'Taxable value', type: 'money' }, { key: 'taxPaise', label: 'GST', type: 'money' }],
    rows, totals: { qty: sum(rows.map(r => r.qty)), taxablePaise: sum(rows.map(r => r.taxablePaise)), taxPaise: sum(rows.map(r => r.taxPaise)) },
    meta: { note: 'Bills of supply are left out. Credit notes reduce the figures. A bill\'s value is shared over its lines in proportion to their value.' } };
}

export interface BookEntry { at: Date; label: string; voucherNo?: string; party?: string; mode?: string; direction: 'IN' | 'OUT'; amountPaise: number }
/** Opening balance, then every receipt and payment in time order with a running balance. */
export function buildCashBook(entries: BookEntry[], o: { title: string; openingPaise: number; from: string; to: string; withMode?: boolean }): Report {
  let bal = o.openingPaise, inP = 0, outP = 0;
  const rows: Record<string, any>[] = [{ time: o.from, label: 'Opening balance', voucherNo: '', party: '', mode: '', inPaise: 0, outPaise: 0, balancePaise: bal }];
  for (const e of [...entries].sort((a, b) => +a.at - +b.at)) {
    const i = e.direction === 'IN' ? e.amountPaise : 0, out = e.direction === 'OUT' ? e.amountPaise : 0;
    bal += i - out; inP += i; outP += out;
    rows.push({ time: IST(e.at), label: e.label, voucherNo: e.voucherNo ?? '', party: e.party ?? '', mode: e.mode ?? '', inPaise: i, outPaise: out, balancePaise: bal });
  }
  const columns: any[] = [{ key: 'time', label: 'Date / time', type: 'text' }, { key: 'voucherNo', label: 'Voucher / bill', type: 'text' }, { key: 'label', label: 'Particulars', type: 'text' }, { key: 'party', label: 'Party', type: 'text' }];
  if (o.withMode) columns.push({ key: 'mode', label: 'Mode', type: 'text' });
  columns.push({ key: 'inPaise', label: 'Received', type: 'money' }, { key: 'outPaise', label: 'Paid', type: 'money' }, { key: 'balancePaise', label: 'Balance', type: 'money' });
  return { title: o.title, period: { from: o.from, to: o.to }, columns, rows, totals: { inPaise: inP, outPaise: outP, balancePaise: bal } };
}

/**
 * Cash-basis income and spending for the period. This is deliberately NOT a profit-and-loss statement:
 * the cost of the pieces sold is not tracked per piece, so true profit cannot be worked out here.
 */
export function buildIncomeStatement(o: { invoices: any[]; purchases: any[]; entries: { source: string; label: string; direction: string; amountPaise: number }[]; from: string; to: string }): Report {
  const gstInv = o.invoices.filter(isGst), sales = sum(o.invoices.map(i => i.totals?.taxable ?? 0));
  const gstOut = sum(gstInv.map(i => i.totals?.gst ?? 0)), bought = sum(o.purchases.map(p => p.subtotalPaise ?? 0)), gstIn = sum(o.purchases.map(p => p.gstPaise ?? 0));
  const of = (src: string) => o.entries.filter(e => e.source === src), amt = (a: any[]) => sum(a.map(e => e.amountPaise));
  const otherIn = amt(of('OTHER_IN')), karigar = amt(of('KARIGAR')), interest = amt(o.entries.filter(e => e.source === 'LOAN' && /interest/i.test(e.label))), otherOut = amt(of('OTHER_OUT'));
  const cats = new Map<string, number>();
  for (const e of of('EXPENSE')) { const c = e.label.includes('—') ? e.label.split('—')[1].trim() : 'Other expenses'; cats.set(c, (cats.get(c) ?? 0) + e.amountPaise); }
  const rows: Record<string, any>[] = [{ group: 'Income', label: 'Sales (before GST, after returns)', amountPaise: sales }];
  if (otherIn) rows.push({ group: 'Income', label: 'Other cash received', amountPaise: otherIn });
  if (interest) rows.push({ group: 'Income', label: 'Loan interest received', amountPaise: interest });
  rows.push({ group: 'Spending', label: 'Purchases from suppliers (before GST)', amountPaise: bought });
  if (karigar) rows.push({ group: 'Spending', label: 'Paid to karigars', amountPaise: karigar });
  for (const [c, a] of [...cats].sort((x, y) => y[1] - x[1])) rows.push({ group: 'Spending', label: `Shop expense — ${c}`, amountPaise: a });
  if (otherOut) rows.push({ group: 'Spending', label: 'Other cash paid out', amountPaise: otherOut });
  rows.push({ group: 'GST (not income or spending)', label: 'GST collected on sales', amountPaise: gstOut }, { group: 'GST (not income or spending)', label: 'GST paid on purchases', amountPaise: gstIn });
  const income = sales + otherIn + interest, spending = bought + karigar + sum([...cats.values()]) + otherOut;
  return { title: 'Income and spending', period: { from: o.from, to: o.to }, columns: [{ key: 'group', label: 'Group', type: 'text' }, { key: 'label', label: 'Particulars', type: 'text' }, { key: 'amountPaise', label: 'Amount', type: 'money' }],
    rows, totals: { incomePaise: income, spendingPaise: spending, differencePaise: income - spending },
    meta: { note: 'This is not a profit-and-loss statement. Purchases are counted when bought, not when the goods are sold, and the cost of each piece sold is not tracked, so the difference is not your profit. Use it as a cash-style summary.' } };
}

export interface PositionInput { customerDuePaise: number; customerAdvancePaise: number; goldLockPaise: number; supplierPayablePaise: number; supplierAdvancePaise: number;
  customerMetalGoldMg: number; customerMetalSilverMg: number; supplierGoldMg: number; supplierSilverMg: number; karigarGoldMg: number; karigarSilverMg: number; rawGoldMg: number; rawSilverMg: number; asOf: string }
/** Balances as they stand now. */
export function buildPosition(p: PositionInput): Report {
  const rows: Record<string, any>[] = [
    { group: 'Money owed to the shop', label: 'Customers owe (dues)', amountPaise: p.customerDuePaise, weightMg: 0 },
    { group: 'Money owed to the shop', label: 'Suppliers hold our advance', amountPaise: p.supplierAdvancePaise, weightMg: 0 },
    { group: 'Money the shop owes', label: 'Customer advances held', amountPaise: p.customerAdvancePaise, weightMg: 0 },
    { group: 'Money the shop owes', label: 'Gold rate-locked advances (value at lock)', amountPaise: p.goldLockPaise, weightMg: 0 },
    { group: 'Money the shop owes', label: 'Owed to suppliers', amountPaise: p.supplierPayablePaise, weightMg: 0 },
    { group: 'Metal the shop owes', label: 'Gold held for customers (fine)', amountPaise: 0, weightMg: p.customerMetalGoldMg },
    { group: 'Metal the shop owes', label: 'Silver held for customers (fine)', amountPaise: 0, weightMg: p.customerMetalSilverMg },
    { group: 'Metal the shop owes', label: 'Gold owed to suppliers (fine)', amountPaise: 0, weightMg: p.supplierGoldMg },
    { group: 'Metal the shop owes', label: 'Silver owed to suppliers (fine)', amountPaise: 0, weightMg: p.supplierSilverMg },
    { group: 'Metal in hand', label: 'Raw gold in stock (fine)', amountPaise: 0, weightMg: p.rawGoldMg },
    { group: 'Metal in hand', label: 'Raw silver in stock (fine)', amountPaise: 0, weightMg: p.rawSilverMg },
    { group: 'Metal in hand', label: 'Gold with karigars (fine)', amountPaise: 0, weightMg: p.karigarGoldMg },
    { group: 'Metal in hand', label: 'Silver with karigars (fine)', amountPaise: 0, weightMg: p.karigarSilverMg }];
  const owedToShop = p.customerDuePaise + p.supplierAdvancePaise, shopOwes = p.customerAdvancePaise + p.goldLockPaise + p.supplierPayablePaise;
  return { title: `Balances as on ${p.asOf}`, columns: [{ key: 'group', label: 'Group', type: 'text' }, { key: 'label', label: 'Particulars', type: 'text' }, { key: 'amountPaise', label: 'Amount', type: 'money' }, { key: 'weightMg', label: 'Weight', type: 'weight' }],
    rows, totals: { owedToShopPaise: owedToShop, shopOwesPaise: shopOwes, netPaise: owedToShop - shopOwes },
    meta: { note: 'Figures as they stand today across all branches. Dairy schemes and loans are separate registers and are not netted here; inventory is not valued.' } };
}
