import type { NewItem } from './new-item';

/**
 * A custom order: jewellery made for one customer.
 *   NEW           taken, nobody is making it yet
 *   WITH_KARIGAR  given to a karigar (a karigar job belongs to it)
 *   READY         the finished piece is in the shop, waiting for its bill
 *   BILLED        sold with a normal bill
 *   CANCELLED     the customer does not want it; the advance stays in his account
 */
export const ORDER_STATUSES = ['NEW', 'WITH_KARIGAR', 'READY', 'BILLED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = { NEW: 'New', WITH_KARIGAR: 'With karigar', READY: 'Ready', BILLED: 'Billed', CANCELLED: 'Cancelled' };
export const OPEN_ORDER: OrderStatus[] = ['NEW', 'WITH_KARIGAR', 'READY'];

/** What is to be made. The weight is the estimate for all pieces together. */
export interface OrderItem { name: string; metal: 'GOLD' | 'SILVER'; karat?: 24 | 22 | 18; purityPct?: number; pieces: number; weightMg?: number }

/** What is wrong with the item, or null. */
export function orderItemProblem(i: OrderItem): string | null {
  if ((i.name ?? '').trim().length < 2) return 'Enter what is to be made';
  if (i.metal === 'GOLD' && ![24, 22, 18].includes(i.karat as number)) return 'Choose the karat (24, 22 or 18)';
  if (i.metal === 'SILVER' && !(i.purityPct && i.purityPct > 0 && i.purityPct <= 100)) return 'Enter the purity of the silver in %';
  if (!Number.isInteger(i.pieces) || i.pieces < 1 || i.pieces > 100) return 'Pieces: 1 to 100';
  if (i.weightMg !== undefined && !(i.weightMg > 0)) return 'Enter the estimated weight';
  return null;
}

/** 22K gold, 92.5% silver */
export const orderMetalText = (i: Pick<OrderItem, 'metal' | 'karat' | 'purityPct'>) => (i.metal === 'GOLD' ? `${i.karat}K gold` : `${i.purityPct}% silver`);

/** What the counter reads out: "Ready", "With karigar"… and how far away the day is. */
export function orderDays(deliveryDate: string, today: string): string {
  const n = Math.round((Date.parse(`${deliveryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : n === -1 ? '1 day late' : `${-n} days late`;
}

/** The finished piece as a line of the bill. Its weight is per piece on a bill; what cannot be divided goes in the customer's favour (under 0.1 g). */
export function orderPiece(item: OrderItem, done: { netMg: number; grossMg?: number }): NewItem {
  const each = (mg: number) => Math.floor(mg / item.pieces);
  return { name: item.name.trim(), metal: item.metal, ...(item.metal === 'GOLD' ? { karat: item.karat } : { purityPct: item.purityPct }), grossMg: each(done.grossMg ?? done.netMg), netMg: each(done.netMg) };
}
