import { payModeLabel, type Paper } from '@ajay/shared';
import { formatINR } from '@/lib/format';
import { phone } from '@/lib/phone';

export interface ReceiptData {
  branchName: string; branchAddress?: string; provisionalNo: string; at: Date;
  customer: { name: string; mobile: string };
  lines: { name: string; qty: number; amountPaise: number }[];
  totals: { jewellery: number; making: number; gst: number; goldExchange: number; silverExchange: number; dairy: number; gold?: number; metalAccount?: number; loyalty?: number; roundOff: number; finalPayable: number };
  gst: boolean; payments: { mode: string; amountPaise: number }[]; advancePaise?: number; duePaise: number;
  fineGoldMg?: number; fineSilverMg?: number;       // only when the branch shows total fine weight on customer papers
}
/** A5 = half of A4; 80 mm = the roll of a thermal printer. */
const pageCss = (p: Paper) => p === '80MM' ? '@page{size:80mm auto;margin:3mm}body{max-width:74mm!important;margin:0!important;font-size:12px}'
  : `@page{size:${p};margin:12mm}body{max-width:none!important;margin:0!important;font-size:${p === 'A4' ? 15 : 13}px}`;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const row = (k: string, v: number) => `<tr><td>${k}</td><td class="r">${formatINR(v)}</td></tr>`;
const g = (mg: number) => `${(mg / 1000).toFixed(3)} g`;

/** Prints a small page in a window of its own, or through the phone inside the Android app. */
function printPage(name: string, height: number, html: string) {
  if (phone) { phone.print(html, name); return; }
  const w = window.open('', '_blank', `width=420,height=${height}`);
  if (!w) return;
  w.document.write(html);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
}

/**
 * Receipt printed while offline. It is NOT a tax invoice: the official invoice number is issued when the bill reaches the server.
 * Like every customer paper it shows old metal only as an amount (and total fine weight if the branch allows) — never weights/rates/purity.
 */
export function printProvisional(r: ReceiptData, paper: Paper = 'A5') {
  const page = pageCss(paper);
  const t = r.totals;
  printPage(r.provisionalNo, 720, `<!doctype html><meta charset="utf-8"><title>${esc(r.provisionalNo)}</title>
<style>body{font:13px system-ui,sans-serif;max-width:300px;margin:12px auto;color:#000}h1{font-size:16px;margin:0}.c{text-align:center}.r{text-align:right}
table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}hr{border:0;border-top:1px dashed #000;margin:8px 0}.big{font-size:16px;font-weight:700}.box{border:1px solid #000;padding:4px;margin:8px 0;font-weight:700}${page}</style>
<div class="c"><h1>${esc(r.branchName)}</h1>${r.branchAddress ? `<div>${esc(r.branchAddress)}</div>` : ''}
<div class="box">PROVISIONAL RECEIPT — NOT A TAX INVOICE</div>
<div>No: <b>${esc(r.provisionalNo)}</b></div><div>${r.at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div></div><hr>
<div>${esc(r.customer.name)} · ${esc(r.customer.mobile)}</div><hr>
<table>${r.lines.map(l => `<tr><td>${esc(l.name)}${l.qty > 1 ? ` × ${l.qty}` : ''}</td><td class="r">${formatINR(l.amountPaise)}</td></tr>`).join('')}</table><hr>
<table>${row('Jewellery', t.jewellery)}${row('Making charges', t.making)}${r.gst ? row('GST', t.gst) : ''}
${t.goldExchange ? row('Old gold', -t.goldExchange) : ''}${t.silverExchange ? row('Old silver', -t.silverExchange) : ''}
${r.fineGoldMg ? `<tr><td>Old gold (fine weight)</td><td class="r">${g(r.fineGoldMg)}</td></tr>` : ''}${r.fineSilverMg ? `<tr><td>Old silver (fine weight)</td><td class="r">${g(r.fineSilverMg)}</td></tr>` : ''}
${t.dairy ? row('Dairy savings', -t.dairy) : ''}${t.gold ? row('Gold entitlement', -t.gold) : ''}${t.metalAccount ? row('Metal from account', -t.metalAccount) : ''}${t.loyalty ? row('Loyalty points', -t.loyalty) : ''}${t.roundOff ? row('Round off', t.roundOff) : ''}
<tr class="big"><td>Net payable</td><td class="r">${formatINR(t.finalPayable)}</td></tr></table><hr>
<table>${r.advancePaise ? row('Advance used', r.advancePaise) : ''}${r.payments.map(p => row(payModeLabel(p.mode), p.amountPaise)).join('')}${r.duePaise ? row('Balance due', r.duePaise) : ''}</table><hr>
<div class="c">Your official ${r.gst ? 'tax invoice' : 'bill'} number is issued when this bill is synced. Please keep this receipt.</div>`);
}

export interface DairySlip { branchName: string; branchAddress?: string; provisionalNo: string; at: Date; customer: { name: string; mobile: string }; schemeNo: string; instalments: number; paidMonths: number; durationMonths: number; mode: string; amountPaise: number }
/** Slip for a dairy instalment taken without internet. The official receipt is issued when it reaches the server. */
export function printDairySlip(r: DairySlip, paper: Paper = 'A5') {
  const line = (k: string, v: string) => `<tr><td>${k}</td><td class="r">${esc(v)}</td></tr>`;
  printPage(r.provisionalNo, 640, `<!doctype html><meta charset="utf-8"><title>${esc(r.provisionalNo)}</title>
<style>body{font:13px system-ui,sans-serif;max-width:300px;margin:12px auto;color:#000}h1{font-size:16px;margin:0}.c{text-align:center}.r{text-align:right}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}hr{border:0;border-top:1px dashed #000;margin:8px 0}.box{border:1px solid #000;padding:4px;margin:8px 0;font-weight:700}${pageCss(paper)}</style>
<div class="c"><h1>${esc(r.branchName)}</h1>${r.branchAddress ? `<div>${esc(r.branchAddress)}</div>` : ''}<div class="box">DAIRY INSTALMENT: PROVISIONAL SLIP</div>
<div>No: <b>${esc(r.provisionalNo)}</b></div><div>${r.at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div></div><hr>
<div>${esc(r.customer.name)}${r.customer.mobile ? ` · ${esc(r.customer.mobile)}` : ''}</div><hr>
<table>${line('Scheme', r.schemeNo)}${line('Instalments paid now', String(r.instalments))}${line('Paid so far', `${r.paidMonths} of ${r.durationMonths}`)}${line('Paid by', payModeLabel(r.mode))}
<tr><td><b>Amount received</b></td><td class="r"><b>${formatINR(r.amountPaise)}</b></td></tr></table><hr>
<div class="c">The official receipt number is given when this slip reaches the server. Please keep this slip.</div>`);
}
