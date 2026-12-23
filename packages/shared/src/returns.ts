import { Paise, roundToRupee } from './pricing';

/**
 * What a customer gets for items that come back, worked out from the bill as it was made: today's rates play no part.
 * A bill's discount, tax, old metal, dairy savings and so on belong to the whole bill, so each piece carries a share in proportion to its
 * price on the bill. Shares are taken from running totals: however a bill is returned, in one go or piece by piece, the credit notes
 * always add up to the bill exactly, to the paisa.
 */
export interface BillLine { productId: any; qty: number; metalValue: Paise; stoneValue?: Paise; making: Paise; huids?: string[]; sku?: string; name?: string; [k: string]: any }
export interface BillTotals { taxable: Paise; discountPaise?: Paise; discountAppliedPaise?: Paise; discountTaxablePaise?: Paise; gstRate?: number; gst: Paise; grossTotal?: Paise; goldExchange?: Paise; silverExchange?: Paise;
  dairy?: Paise; gold?: Paise; metalAccount?: Paise; loyalty?: Paise; exactPayable?: Paise; roundOff?: Paise; finalPayable: Paise; [k: string]: any }
export interface Bill { lines: BillLine[]; totals: BillTotals; loyaltyPoints?: number; earnedPoints?: number }
export interface ReturnPick { productId: string; qty: number; huids?: string[] }
/** One item of the bill and how much of it is still with the customer. */
export interface ReturnableItem { productId: string; name?: string; sku?: string; qtySold: number; qtyReturned: number; qtyLeft: number; huidsLeft: string[] }

const unit = (l: BillLine) => (l.metalValue + (l.stoneValue ?? 0) + l.making) / l.qty;
const sameHuid = (a: string) => a.trim().toUpperCase();

export function returnableItems(bill: { lines: BillLine[] }, returned: { lines: BillLine[] }[]): ReturnableItem[] {
  return bill.lines.map(l => {
    const id = String(l.productId), back = returned.flatMap(r => r.lines.filter(x => String(x.productId) === id)), qtyReturned = back.reduce((s, x) => s + x.qty, 0);
    const gone = new Set(back.flatMap(x => x.huids ?? []).map(sameHuid));
    return { productId: id, name: l.name, sku: l.sku, qtySold: l.qty, qtyReturned, qtyLeft: l.qty - qtyReturned, huidsLeft: (l.huids ?? []).filter(h => !gone.has(sameHuid(h))) };
  });
}

/** `picks` empty = everything that is still with the customer. Throws a message for the user when a pick is not possible. */
export function priceReturn(bill: Bill, returned: { lines: BillLine[] }[], picks?: ReturnPick[]) {
  const items = returnableItems(bill, returned), left = items.filter(i => i.qtyLeft > 0);
  if (!left.length) throw new Error('Everything on this bill has been returned already');
  const chosen = picks?.length ? picks : left.map(i => ({ productId: i.productId, qty: i.qtyLeft }) as ReturnPick);
  if (new Set(chosen.map(p => String(p.productId))).size !== chosen.length) throw new Error('The same item is listed twice');

  const lines = chosen.map(p => {
    const item = items.find(i => i.productId === String(p.productId)), l = bill.lines.find(x => String(x.productId) === String(p.productId));
    if (!item || !l) throw new Error('That item is not on this bill');
    const what = item.name ?? item.sku ?? 'item';
    if (!Number.isInteger(p.qty) || p.qty < 1) throw new Error(`${what}: enter how many pieces came back`);
    if (p.qty > item.qtyLeft) throw new Error(item.qtyLeft ? `${what}: only ${item.qtyLeft} can still be returned` : `${what} has been returned already`);
    let huids = (p.huids ?? []).map(sameHuid);
    for (const h of huids) if (!item.huidsLeft.some(x => sameHuid(x) === h)) throw new Error(`HUID ${h} is not on this bill, or has been returned already`);
    if (new Set(huids).size !== huids.length) throw new Error('The same HUID is chosen twice');
    if (p.qty === item.qtyLeft) huids = item.huidsLeft;                             // all that is left: nothing to choose
    const without = item.qtyLeft - item.huidsLeft.length;                            // pieces that were sold without a HUID
    if (huids.length > p.qty || p.qty - huids.length > without) throw new Error(`${what}: choose the HUID of ${p.qty === 1 ? 'the piece that' : `the ${p.qty} pieces that`} came back`);
    const { huids: _, ...rest } = l;
    return { ...rest, qty: p.qty, ...(huids.length && { huids }), metalValue: (l.metalValue / l.qty) * p.qty, ...(l.stoneValue !== undefined && { stoneValue: (l.stoneValue / l.qty) * p.qty }), making: (l.making / l.qty) * p.qty } as BillLine;
  });

  const t = bill.totals, whole = bill.lines.reduce((s, l) => s + unit(l) * l.qty, 0);
  const priced = new Map(bill.lines.map(l => [String(l.productId), unit(l)]));
  const before = items.reduce((s, i) => s + priced.get(i.productId)! * i.qtyReturned, 0), now = lines.reduce((s, l) => s + unit(l) * l.qty, 0);
  const last = items.every(i => i.qtyLeft === (chosen.find(p => String(p.productId) === i.productId)?.qty ?? 0));
  const first = items.every(i => !i.qtyReturned);
  /** The running total of an amount, when this much of the bill has come back. */
  const upTo = (amount: Paise | undefined, base: number, all: boolean) => (all ? amount ?? 0 : whole ? Math.round(((amount ?? 0) * base) / whole) : 0);
  const before0 = (f: (base: number, all: boolean) => number) => (first ? 0 : f(before, false));
  const part = (f: (base: number, all: boolean) => number) => f(before + now, last) - before0(f);
  const share = (amount?: Paise) => part((b, all) => upTo(amount, b, all));

  const jewellery = lines.reduce((s, l) => s + l.metalValue + (l.stoneValue ?? 0), 0), making = lines.reduce((s, l) => s + l.making, 0), taxableBeforeDiscount = jewellery + making;
  const discountTaxablePaise = share(t.discountTaxablePaise ?? (whole - t.taxable)), makingDiscountPaise = Math.min(discountTaxablePaise, making), productDiscountPaise = discountTaxablePaise - makingDiscountPaise;
  const taxable = taxableBeforeDiscount - discountTaxablePaise, gst = share(t.gst), cgst = part((b, all) => Math.floor(upTo(t.gst, b, all) / 2)), grossTotal = taxable + gst;
  const goldExchange = share(t.goldExchange), silverExchange = share(t.silverExchange), dairy = share(t.dairy), gold = share(t.gold), metalAccount = share(t.metalAccount), loyalty = share(t.loyalty);
  const subtotal = grossTotal - goldExchange - silverExchange, exactPayable = subtotal - dairy - gold - metalAccount - loyalty;
  const exactOnBill = t.exactPayable ?? t.finalPayable - (t.roundOff ?? 0);
  const payable = (b: number, all: boolean) => (all ? t.finalPayable : roundToRupee(upTo(exactOnBill, b, false)));
  const finalPayable = part(payable);
  const totals = { jewellery, making, taxableBeforeDiscount, discountPaise: share(t.discountPaise), discountAppliedPaise: share(t.discountAppliedPaise), makingAfterDiscount: making - makingDiscountPaise, jewelleryAfterDiscount: jewellery - productDiscountPaise,
    makingDiscountPaise, productDiscountPaise, discountTaxablePaise, taxable, gstRate: t.gstRate, cgst, sgst: gst - cgst, gst, grossTotal, goldExchange, silverExchange, subtotal, dairy, gold, metalAccount, loyalty, exactPayable, roundOff: finalPayable - exactPayable, finalPayable };

  // What the customer gave other than money (old metal, dairy savings, gold) comes back as money, in whole rupees. Points come back as points.
  const otherOnBill = (b: number, all: boolean) => roundToRupee([t.goldExchange, t.silverExchange, t.dairy, t.gold, t.metalAccount].reduce((s: number, x) => s + upTo(x, b, all), 0));
  const moneyPaise = finalPayable + part(otherOnBill), pointsBack = share(bill.loyaltyPoints), pointsValuePaise = loyalty;
  return { lines, totals, last, moneyPaise, pointsBack, pointsValuePaise,
    /** The value of the goods with tax, as the credit note shows it. */
    valuePaise: moneyPaise + pointsValuePaise,
    /** Points this part of the bill had earned; they are taken off again. */
    earnedBack: part((b, all) => (all ? bill.earnedPoints ?? 0 : whole ? Math.floor(((bill.earnedPoints ?? 0) * b) / whole) : 0)) };
}
export type PricedReturn = ReturnType<typeof priceReturn>;

/** How the money of a return is given: paid out, kept as the customer's advance, or taken off what he owes. */
export interface ReturnSettlement { refundPaise: number; advancePaise: number; duePaise: number }
export interface ReturnMoney { moneyPaise: number; /** still unpaid of this very bill */ billDuePaise: number; /** what the customer owes in all */ customerDuePaise: number; /** money he paid for this bill, less what was given back */ paidPaise: number }
/** What is still unpaid of this bill is cleared first; then the money he paid goes back; the rest (from old metal, dairy, advance…) is kept as advance. */
export function suggestSettlement(m: ReturnMoney): ReturnSettlement {
  const duePaise = Math.min(m.moneyPaise, m.billDuePaise), refundPaise = Math.min(m.moneyPaise - duePaise, Math.max(0, m.paidPaise));
  return { duePaise, refundPaise, advancePaise: m.moneyPaise - duePaise - refundPaise };
}
/** Why a settlement is not possible, or null. */
export function settlementProblem(m: ReturnMoney, s: ReturnSettlement, inr: (paise: number) => string): string | null {
  const least = Math.min(m.moneyPaise, m.billDuePaise);
  if (s.duePaise > m.customerDuePaise) return `The customer owes only ${inr(m.customerDuePaise)}`;
  if (s.duePaise < least) return `${inr(m.billDuePaise)} of this bill is still unpaid. Take ${inr(least)} off the due first.`;
  const sum = s.refundPaise + s.advancePaise + s.duePaise;
  if (sum !== m.moneyPaise) return `Paid back, advance and due together are ${inr(sum)}. They must be ${inr(m.moneyPaise)}.`;
  return null;
}
