// All money in paise (integers), weights in milligrams. No floats in storage.
export type Paise = number;

export interface InvoiceLine {
  name: string; sku: string; metalValue: Paise; making: Paise;
  hsn?: string; qty?: number; karat?: number; purityPct?: number; grossMg?: number; netMg?: number; // jewellery details (customer-visible)
  huids?: string[];   // hallmark ids of the pieces on this line
  photo?: string;     // address of the picture that is printed next to it
  diamond?: { summary: string; count: number; caratHundredths: number; stones: unknown[] };   // stone details of a diamond piece
  ratePerGramPaise?: Paise; makingType?: 'PER_GRAM' | 'FLAT' | 'PERCENT'; makingValue?: number;   // applied SALE rate + making method (customer-visible)
}
export interface ExchangeItem {
  metal: 'GOLD' | 'SILVER';
  grossMg: number; lessMg: number;
  purityPct: number;            // tested purity of the old metal, e.g. 91.6
  ratePerGramPaise: Paise;      // admin-controlled EXCHANGE rate (gold: 22K rate; silver: silver rate)
  remarks?: string | null;
}
export interface PricingInput {
  lines: InvoiceLine[];
  gstRatePct?: number;          // default 3 (jewellery)
  exchanges?: ExchangeItem[];
  dairyAdjustment?: Paise;      // requested
  dairyAvailable?: Paise;       // ledger balance usable
  goldAdjustment?: Paise;       // value of gold entitlement used (weight × the bill's rate for that purity)
  loyaltyAdjustment?: Paise;    // value of loyalty points used
  metalAccountAdjustment?: Paise; // value of metal taken from the customer's metal account
  discountPaise?: Paise;        // fixed discount, deducted before GST
}

export const roundToRupee = (paise: Paise): Paise => Math.round(paise / 100) * 100;

export const netMg = (e: ExchangeItem) => {
  if (e.lessMg < 0 || e.lessMg > e.grossMg) throw new Error('Invalid less weight');
  return e.grossMg - e.lessMg;
};
/** Fine weight (mg) = net weight × purity %. */
export const fineMg = (e: ExchangeItem) => Math.round((netMg(e) * e.purityPct) / 100);
/** Old-metal value = fine weight × exchange rate. */
export const exchangeValue = (e: ExchangeItem): Paise => Math.round((fineMg(e) * e.ratePerGramPaise) / 1000);

export function calculate(input: PricingInput) {
  const gstRate = input.gstRatePct ?? 3;
  const jewellery = input.lines.reduce((s, l) => s + l.metalValue, 0);
  const making = input.lines.reduce((s, l) => s + l.making, 0);
  const taxableBeforeDiscount = jewellery + making;
  const discountPaise = input.discountPaise ?? 0;

  if (!Number.isSafeInteger(discountPaise) || discountPaise < 0)
    throw new Error('Discount must be a non-negative whole amount in paise');

  const gstFor = (base: number) => Math.round((base * gstRate) / 100);
  const grossFor = (base: number) => base + gstFor(base);
  const originalGrossTotal = grossFor(taxableBeforeDiscount);

  if (discountPaise > originalGrossTotal)
    throw new Error('Discount cannot exceed the gross bill amount');

  // Find the closest taxable base whose GST-inclusive amount matches the target.
  // On a one-paise tie, prefer the higher payable amount rather than over-discounting.
  const closestBaseForGross = (min: number, max: number, target: number) => {
    let lo = min, hi = max, best = min;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const amount = grossFor(mid);
      const bestAmount = grossFor(best);
      if (Math.abs(amount - target) < Math.abs(bestAmount - target) ||
        (Math.abs(amount - target) === Math.abs(bestAmount - target) && amount > bestAmount)) {
        best = mid;
      }
      if (amount < target) lo = mid + 1;
      else if (amount > target) hi = mid - 1;
      else return mid;
    }
    for (const candidate of [lo, hi]) {
      if (candidate < min || candidate > max) continue;
      const amount = grossFor(candidate);
      const bestAmount = grossFor(best);
      if (Math.abs(amount - target) < Math.abs(bestAmount - target) ||
        (Math.abs(amount - target) === Math.abs(bestAmount - target) && amount > bestAmount)) {
        best = candidate;
      }
    }
    return best;
  };

  let jewelleryAfterDiscount = jewellery;
  let makingAfterDiscount = making;
  const grossAfterRemovingAllMaking = grossFor(jewellery);
  const makingDiscountCapacity = originalGrossTotal - grossAfterRemovingAllMaking;

  if (discountPaise <= makingDiscountCapacity) {
    // Discount is absorbed by making charges first.
    makingAfterDiscount = closestBaseForGross(0, making, grossFor(making) - discountPaise);
  } else {
    // Making is fully removed; any remaining discount reduces product value.
    makingAfterDiscount = 0;
    const remainingProductDiscount = discountPaise - makingDiscountCapacity;
    jewelleryAfterDiscount = closestBaseForGross(0, jewellery, grossFor(jewellery) - remainingProductDiscount);
  }

  const makingDiscountPaise = making - makingAfterDiscount;
  const productDiscountPaise = jewellery - jewelleryAfterDiscount;
  const discountTaxablePaise = makingDiscountPaise + productDiscountPaise;
  const taxable = jewelleryAfterDiscount + makingAfterDiscount;
  const gst = gstFor(taxable);
  const cgst = Math.floor(gst / 2), sgst = gst - cgst;
  const grossTotal = taxable + gst;
  const discountAppliedPaise = originalGrossTotal - grossTotal;

  const ex = input.exchanges ?? [];
  const goldExchange = ex.filter(e => e.metal === 'GOLD').reduce((s, e) => s + exchangeValue(e), 0);
  const silverExchange = ex.filter(e => e.metal === 'SILVER').reduce((s, e) => s + exchangeValue(e), 0);
  const subtotal = grossTotal - goldExchange - silverExchange;

  const dairy = input.dairyAdjustment ?? 0;
  if (dairy < 0) throw new Error('Dairy adjustment cannot be negative');
  if (dairy > (input.dairyAvailable ?? 0)) throw new Error('Dairy adjustment exceeds ledger balance');
  if (dairy > Math.max(subtotal, 0)) throw new Error('Dairy adjustment exceeds payable');

  const gold = input.goldAdjustment ?? 0;
  if (gold < 0) throw new Error('Gold adjustment cannot be negative');
  if (gold > Math.max(subtotal - dairy, 0)) throw new Error('Gold entitlement used is more than the payable amount');

  const metalAccount = input.metalAccountAdjustment ?? 0;
  if (metalAccount < 0) throw new Error('Metal account adjustment cannot be negative');
  if (metalAccount > Math.max(subtotal - dairy - gold, 0)) throw new Error('Metal from the customer\'s account is worth more than the payable amount');
  const loyalty = input.loyaltyAdjustment ?? 0;
  if (loyalty < 0) throw new Error('Loyalty adjustment cannot be negative');
  if (loyalty > Math.max(subtotal - dairy - gold - metalAccount, 0)) throw new Error('Loyalty points used are worth more than the payable amount');

  const exactPayable = subtotal - dairy - gold - metalAccount - loyalty;
  const finalPayable = roundToRupee(exactPayable);
  const roundOff = finalPayable - exactPayable;

  return {
    jewellery, making, taxableBeforeDiscount, discountPaise, discountAppliedPaise,
    makingAfterDiscount, jewelleryAfterDiscount, makingDiscountPaise, productDiscountPaise,
    discountTaxablePaise, taxable, gstRate, cgst, sgst, gst, grossTotal,
    goldExchange, silverExchange, subtotal, dairy, gold, metalAccount, loyalty, exactPayable, roundOff, finalPayable,
    exchangeDetail: ex.map(e => ({ ...e, netMg: netMg(e), fineMg: fineMg(e), value: exchangeValue(e) })),
  };
}

/** Backend-enforced whitelist: nothing about internal rates or dairy breakdown can leak. */
export function toCustomerInvoice(r: ReturnType<typeof calculate>, lines: InvoiceLine[],
  meta: { customer: string; remarks?: string },
  opts: { exchangeDisplay?: 'AMOUNT' | 'AMOUNT_AND_FINE_WEIGHT'; goldFineMg?: number; silverFineMg?: number;
    settlement?: { advance: number; received: number; due: number };
    goldRedemptions?: { karat: number; goldMg: number; invoiceRatePaise: number; valuePaise: number }[];
    loyalty?: { redeemedPoints?: number; earnedPoints?: number };
    metalAccount?: { fineMg: number } } = {}) {
  return {
    customer: meta.customer, remarks: meta.remarks ?? '',
    items: lines.map(l => ({
      name: l.name, sku: l.sku,
      ...(l.hsn && { hsn: l.hsn }), ...(l.qty !== undefined && { qty: l.qty }),
      ...(l.karat !== undefined && { karat: l.karat }),
      ...(l.purityPct !== undefined && { purityPct: l.purityPct }),
      ...(l.grossMg !== undefined && { grossWeightMg: l.grossMg }),
      ...(l.netMg !== undefined && { netWeightMg: l.netMg }),
      // Sale rate applied and making charge are shown on the invoice. Old-metal (exchange) rates are never part of this view.
      jewelleryValue: l.metalValue, making: l.making, ...(l.huids?.length && { huids: l.huids }), ...(l.photo && { photo: l.photo }), ...(l.diamond && { diamond: l.diamond }),
      ...(l.ratePerGramPaise !== undefined && { ratePerGramPaise: l.ratePerGramPaise }),
      ...(l.makingType !== undefined && { makingType: l.makingType, makingValue: l.makingValue }),
      amount: l.metalValue + l.making,
    })),
    jewelleryTotal: r.jewellery, makingTotal: r.making,
    taxableBeforeDiscount: r.taxableBeforeDiscount,
    discountPaise: r.discountPaise,
    discountAppliedPaise: r.discountAppliedPaise,
    makingAfterDiscount: r.makingAfterDiscount,
    jewelleryAfterDiscount: r.jewelleryAfterDiscount,
    makingDiscountPaise: r.makingDiscountPaise,
    productDiscountPaise: r.productDiscountPaise,
    discountTaxablePaise: r.discountTaxablePaise,
    taxable: r.taxable,
    gst: { cgst: r.cgst, sgst: r.sgst, total: r.gst, ratePct: r.gstRate },
    oldGoldExchange: r.goldExchange,
    oldSilverExchange: r.silverExchange,
    ...(opts.exchangeDisplay === 'AMOUNT_AND_FINE_WEIGHT' &&
      { oldGoldFineWeightMg: opts.goldFineMg ?? 0, oldSilverFineWeightMg: opts.silverFineMg ?? 0 }),
    dairyAdjustment: r.dairy,
    ...(r.gold && { goldAdjustment: r.gold }),
    ...(r.loyalty && { loyaltyAdjustment: r.loyalty }),
    ...(r.metalAccount && { metalAccountAdjustment: r.metalAccount }),
    ...(opts.goldRedemptions?.length && { goldRedemptions: opts.goldRedemptions }),
    ...(opts.metalAccount?.fineMg && { metalAccountFineMg: opts.metalAccount.fineMg }),
    ...(opts.loyalty?.redeemedPoints && { loyaltyRedeemedPoints: opts.loyalty.redeemedPoints }),
    ...(opts.loyalty?.earnedPoints && { loyaltyEarnedPoints: opts.loyalty.earnedPoints }),
    roundOff: r.roundOff,
    ...(opts.settlement && { advanceAdjusted: opts.settlement.advance, amountReceived: opts.settlement.received, balanceDue: opts.settlement.due }),
    netPayable: r.finalPayable,
  };
}
