/**
 * How the shop's goods are ordered: metal → group → category → subcategory (design) → product.
 * The metal and the group belong to the product, so one category such as Ring serves gold and silver, ladies, gents and children. Which of
 * these places a category is offered in is ticked on the Categories page; no category is written down in the program.
 */
export const METALS = ['GOLD', 'SILVER', 'DIAMOND'] as const;
export type Metal = (typeof METALS)[number];
export const GROUPS = ['LADIES', 'GENTS', 'BACHHA', 'OTHERS'] as const;
export type Group = (typeof GROUPS)[number];
export const METAL_LABEL: Record<Metal, string> = { GOLD: 'Gold', SILVER: 'Silver', DIAMOND: 'Diamond' };
export const GROUP_LABEL: Record<Group, string> = { LADIES: 'Ladies', GENTS: 'Gents', BACHHA: 'Bachha', OTHERS: 'Others' };

/** One place a category is offered in, for example SILVER-LADIES. */
export type Place = `${Metal}-${Group}`;
export const PLACES = METALS.flatMap(m => GROUPS.map(g => `${m}-${g}` as Place));
/** The key of a picture that serves every place without one of its own. */
export const EVERYWHERE = 'ALL';
export const groupsOf = (places: readonly string[] | undefined, metal: string) => GROUPS.filter(g => places?.includes(`${metal}-${g}`));

/** A first name for a product: its design, or for whom and what it is (Gents Ring). */
export const nameFor = (group: Group | '' | undefined, category?: string, design?: string) => design || (category ? `${group && group !== 'OTHERS' ? `${GROUP_LABEL[group]} ` : ''}${category}` : '');

/** The picture for a place: its own, the one for everywhere, another one of the same metal, any. */
export function pictureFor(pictures: Record<string, string> | undefined | null, place?: string): string | undefined {
  const p = pictures ?? {}, metal = place?.split('-')[0];
  return (place && p[place]) || p[EVERYWHERE] || (metal && PLACES.filter(x => x.startsWith(`${metal}-`)).map(x => p[x]).find(Boolean)) || PLACES.map(x => p[x]).find(Boolean) || undefined;
}

// ---- product codes: SIL-LAD-PAY-0001 ----
export const METAL_CODE: Record<Metal, string> = { GOLD: 'GLD', SILVER: 'SIL', DIAMOND: 'DIA' };
export const GROUP_CODE: Record<Group, string> = { LADIES: 'LAD', GENTS: 'GEN', BACHHA: 'BAB', OTHERS: 'COM' };
export const CATEGORY_CODE = /^[A-Z]{3}$/;
export const codePrefix = (metal: Metal, group: Group, categoryCode: string) => `${METAL_CODE[metal]}-${GROUP_CODE[group]}-${categoryCode}`;

/** Three letters for a new category: the first letter and the consonants after it (Ring → RNG, Chain → CHN), or the next free ones. */
export function proposeCode(name: string, taken: readonly string[]): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '') || 'X', rest = letters.slice(1), used = new Set(taken);
  const picks = [rest.replace(/[AEIOU]/g, '').replace(/(.)\1+/g, '$1'), rest].flatMap(r => { const out: string[] = []; for (let i = 0; i < r.length; i++) for (let k = i + 1; k < r.length; k++) out.push(letters[0] + r[i] + r[k]); return out; });
  const free = [...picks, (letters + 'XX').slice(0, 3)].find(c => !used.has(c));
  if (free) return free;
  for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(letters[0] + a + b)) return letters[0] + a + b;
  throw new Error('No free code is left');
}

// ---- making charge ----
export type MakingType = 'PER_GRAM' | 'FLAT' | 'PERCENT';
/** PER_GRAM: paise per gram of net weight · FLAT: paise per piece · PERCENT: hundredths of a percent of the metal value */
export interface Making { makingType: MakingType; makingValue: number }
/** The branch's making charge for all items without one of their own, per metal. */
export type StandardMaking = Partial<Record<Metal, Making | null>>;
/** The product with the making charge that counts for it at this branch. `customMaking: false`: the standard one. True, or an older product without this mark: its own. */
export function withMaking<T extends { metal: string; customMaking?: boolean; makingType?: MakingType; makingValue?: number }>(p: T, standard?: StandardMaking | null): T {
  if (p.customMaking !== false) return p;
  const s = standard?.[p.metal as Metal];
  return { ...p, makingType: s?.makingType ?? 'FLAT', makingValue: s?.makingValue ?? 0 };
}
export const makingInWords = (m?: Making | null) => {
  if (!m) return 'not set';
  const n = (m.makingValue / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return m.makingType === 'PERCENT' ? `${n}% of the metal value` : m.makingType === 'PER_GRAM' ? `₹${n} per gram` : `₹${n} per piece`;
};
