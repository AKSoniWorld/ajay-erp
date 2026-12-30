import type { QuoteProduct } from './pricing';

/**
 * An item that is sold although it is not in the system: its basic details are typed on the bill. The bill gives it an id of its own
 * (24 hex characters, like every record). When the bill is finished the server adds the piece to stock and sells it in the same step,
 * so stock, HUID, returns and reports treat it like any other item. It stays hidden from the product list until it comes back.
 */
export interface NewItem { name: string; metal: 'GOLD' | 'SILVER' | 'DIAMOND'; karat?: 24 | 22 | 18; purityPct?: number; grossMg: number; netMg?: number; stoneValuePaise?: number; hsn?: string }
type Making = { makingType?: 'PER_GRAM' | 'FLAT' | 'PERCENT'; makingValue?: number };

export const GOLD_PURITY: Record<number, number> = { 24: 100, 22: 91.6, 18: 75 };

/** What is wrong with the details, or null. */
export function newItemProblem(i: NewItem): string | null {
  if ((i.name ?? '').trim().length < 2) return 'Enter the name of the item';
  if (i.metal === 'GOLD' && !(i.karat && GOLD_PURITY[i.karat])) return `${i.name}: choose the karat (24, 22 or 18)`;
  if (i.metal !== 'GOLD' && !(i.purityPct && i.purityPct > 0 && i.purityPct <= 100)) return `${i.name}: enter the purity in %`;
  if (!(i.grossMg > 0)) return `${i.name}: enter the gross weight`;
  if (i.netMg !== undefined && (i.netMg < 0 || i.netMg > i.grossMg)) return `${i.name}: the net weight cannot be more than the gross weight`;
  return null;
}

/** The item as something that can be priced. The making charge typed on the bill is its own. Throws when the details are not complete. */
export function productOfNewItem(id: string, i: NewItem, m: Making = {}): QuoteProduct {
  const problem = newItemProblem(i);
  if (problem) throw new Error(problem);
  return { _id: id, name: i.name.trim(), sku: 'NEW', hsn: i.hsn || '7113', metal: i.metal, ...(i.metal === 'GOLD' && { karat: i.karat }), purityPct: i.metal === 'GOLD' ? GOLD_PURITY[i.karat!] : i.purityPct!,
    grossMg: i.grossMg, netMg: i.netMg ?? i.grossMg, makingType: m.makingType ?? 'FLAT', makingValue: m.makingValue ?? 0, stoneValuePaise: i.stoneValuePaise ?? 0, active: true };
}

/** An id in the form the database uses: the time in seconds, then 16 random hex characters. */
export function newRecordId(random: () => number = Math.random): string {
  return Math.floor(Date.now() / 1000).toString(16).padStart(8, '0') + Array.from({ length: 16 }, () => Math.floor(random() * 16).toString(16)).join('');
}
