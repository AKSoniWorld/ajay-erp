/**
 * The bill a till saves while offline, in the exact shape the server accepts (OfflineSaleDto).
 *
 * The tax mode (GST / without GST) is NOT part of it: the server decides it from the branch's own setting, and rejects a bill that
 * names one ("taxMode should not exist") so a device can never choose how a sale is taxed. The till therefore prices an offline
 * bill with the branch's tax mode too, so its total matches what the server works out.
 */
export interface OfflineSaleInput {
  branchId: string;
  customer: { _id?: string; name: string; mobile?: string; isNew?: boolean };
  lines: unknown[];
  exchanges?: unknown[];
  dairy?: unknown[];
  discountPaise?: number;
  rateOverrides?: Record<string, number>;
  payments: { mode: string; amountPaise: number }[];
  allowDue?: boolean;
  payablePaise: number;
  offlineAt: string;
  provisionalNo: string;
}

export function buildOfflineSalePayload(i: OfflineSaleInput): Record<string, unknown> {
  return {
    branchId: i.branchId,
    ...(i.customer.isNew ? { customer: { name: i.customer.name, mobile: i.customer.mobile } } : { customerId: i.customer._id }),
    lines: i.lines,
    ...(i.exchanges?.length && { exchanges: i.exchanges }),
    ...(i.dairy?.length && { dairy: i.dairy }),
    ...(i.discountPaise && i.discountPaise > 0 && { discountPaise: i.discountPaise }),
    ...(i.rateOverrides && Object.keys(i.rateOverrides).length > 0 && { rateOverrides: i.rateOverrides }),
    payments: i.payments,
    ...(i.allowDue && { allowDue: true }),
    clientTotals: { finalPayable: i.payablePaise },
    offlineAt: i.offlineAt,
    provisionalNo: i.provisionalNo,
  };
}

/** Bills saved by an older version of the till carry a taxMode and were refused by the server. */
export const LEGACY_TAXMODE_ERROR = /taxMode should not exist/i;
export function stripTaxMode<T extends Record<string, unknown>>(payload: T): Omit<T, 'taxMode'> {
  if (!Object.prototype.hasOwnProperty.call(payload, 'taxMode')) return payload;
  const { taxMode: _ignored, ...rest } = payload;
  return rest;
}
