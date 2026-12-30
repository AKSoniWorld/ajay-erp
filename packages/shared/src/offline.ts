/**
 * The bill a till saves while offline, in the exact shape the server accepts (OfflineSaleDto).
 *
 * It carries the tax mode the customer was billed with (GST / without GST) and any rate typed for the bill, under the same rules as a
 * bill made with a connection: an unregistered branch cannot charge GST, and only the owner or admin may type a rate.
 */
export interface OfflineSaleInput {
  branchId: string;
  customer: { _id?: string; name: string; mobile?: string; pan?: string; gstin?: string; isNew?: boolean };
  lines: unknown[];
  exchanges?: unknown[];
  dairy?: unknown[];
  discountPaise?: number;
  taxMode: 'GST' | 'NON_GST';
  rateOverrides?: Record<string, number>;
  payments: { mode: string; amountPaise: number }[];
  allowDue?: boolean;
  payablePaise: number;
  offlineAt: string;
  provisionalNo: string;
  printPhotos?: boolean;
  orderId?: string;                                        // the custom order this bill is for
}

export function buildOfflineSalePayload(i: OfflineSaleInput): Record<string, unknown> {
  return {
    branchId: i.branchId,
    ...(i.customer.isNew ? { customer: { name: i.customer.name, mobile: i.customer.mobile, ...(i.customer.pan && { pan: i.customer.pan }), ...(i.customer.gstin && { gstin: i.customer.gstin }) } } : { customerId: i.customer._id }),
    lines: i.lines,
    ...(i.exchanges?.length && { exchanges: i.exchanges }),
    ...(i.dairy?.length && { dairy: i.dairy }),
    ...(i.discountPaise && i.discountPaise > 0 && { discountPaise: i.discountPaise }),
    taxMode: i.taxMode,
    ...(i.rateOverrides && Object.keys(i.rateOverrides).length > 0 && { rateOverrides: i.rateOverrides }),
    payments: i.payments,
    ...(i.allowDue && { allowDue: true }),
    clientTotals: { finalPayable: i.payablePaise },
    offlineAt: i.offlineAt,
    provisionalNo: i.provisionalNo,
    ...(i.printPhotos === false && { printPhotos: false }),
    ...(i.orderId && { orderId: i.orderId }),
  };
}

/** The server's answer, up to December 2026, to a saved bill that named its tax mode. It accepts such bills now, so they are sent again. */
export const LEGACY_TAXMODE_ERROR = /taxMode should not exist/i;

/** A rate typed on a bill may differ from the branch's rate by at most 25% (typo guard). The same check runs on the till and on the server. */
export const manualRateTooFar = (typedPaise: number, shopPaise: number) => Math.abs(typedPaise - shopPaise) / shopPaise > 0.25;

/** A draft bill on the server and the bill's own id. The server never records the same id twice, whichever way the bill arrives. */
export interface HeldDraft { id: string; uuid: string }

/** The server said no (4xx): it did not do the work. Anything else, such as a lost connection or a gateway error, leaves it unknown. */
export const serverRefused = (e: any) => typeof e?.status === 'number' && e.status >= 400 && e.status < 500 && e.status !== 408;

/**
 * Finishes a bill with a connection, exactly once.
 *
 * Until `finalize` is sent nothing is sold, so an error before that simply means "try again". Once it is sent and no clear answer comes
 * back, the server may well have finished the bill. It must then never be made again: the caller sends the same bill with the same id
 * through the queue, where the server recognises it. `hold` keeps that copy before finalizing, so closing the page cannot lose it either.
 */
export async function finishOnce(p: {
  draft: HeldDraft | null;                                 // left by an earlier try that the server refused
  newId: () => string;
  create: (uuid: string) => Promise<any>;
  update: (id: string) => Promise<any>;
  onDraft: (d: HeldDraft) => void;
  hold: (uuid: string, pricedAt: string) => Promise<unknown>;
  finalize: (id: string) => Promise<any>;
  release: (uuid: string) => Promise<unknown>;
}): Promise<{ done: true; invoice: any } | { done: false; invoice: null; uuid: string; pricedAt: string }> {
  let draft = p.draft, doc: any;
  if (draft) doc = await p.update(draft.id);
  else {
    const uuid = p.newId();                                // a new id each time: a lost draft may hold an older version of the cart
    doc = await p.create(uuid);
    if (!doc?._id) throw new TypeError('The server sent an unexpected answer');
    draft = { id: String(doc._id), uuid }; p.onDraft(draft);
  }
  const { uuid } = draft, pricedAt = new Date(doc?.updatedAt ?? Date.now()).toISOString();   // the server's clock, so the same rates apply later
  await p.hold(uuid, pricedAt).catch(() => undefined);     // a browser without storage can still bill online
  let invoice: any;
  try { invoice = await p.finalize(draft.id); }
  catch (e) {
    if (!serverRefused(e)) return { done: false, invoice: null, uuid, pricedAt };
    await p.release(uuid).catch(() => undefined); throw e;
  }
  if (!invoice?.number) return { done: false, invoice: null, uuid, pricedAt };
  await p.release(uuid).catch(() => undefined);            // if this fails the copy is sent later and recognised
  return { done: true, invoice };
}
