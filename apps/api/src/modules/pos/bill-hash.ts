import { createHash } from 'crypto';
import { canonicalJson } from '../../common/utils/canonical-json';

/** Tamper-evident hash over everything the invoice (and its internal exchange record) depends on. */
export function computeHash(d: any): string {
  return createHash('sha256').update(canonicalJson({
    number: d.number, type: d.type, taxMode: d.taxMode ?? 'GST', branchId: d.branchId, customerId: d.customerId, lines: d.lines,
    exchanges: d.exchanges ?? [], dairy: d.dairy ?? [], advancePaise: d.advancePaise ?? 0, duePaise: d.duePaise ?? 0, totals: d.totals, payments: d.payments, rates: d.rates ?? {},
    creditNoteOf: d.creditNoteOf ?? null, finalizedAt: d.finalizedAt,
    ...(d.gold?.length ? { gold: d.gold } : {}),
    ...(d.loyalty?.points ? { loyalty: d.loyalty } : {}),
    ...(d.metalAccount?.fineMg ? { metalAccount: d.metalAccount } : {}),   // only when gold was used, so seals of older invoices stay valid
    ...(d.settlement ? { settlement: d.settlement } : {}),                 // only on credit notes made since items can be returned one by one
  })).digest('hex');
}
