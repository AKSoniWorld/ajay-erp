/**
 * Pure stock-summary maths (no database), so the rules are easy to test.
 *  - Itemised stock = branch stock of individual products: pieces × the product's own weights.
 *  - Combined stock = what is still left in OPEN combined lots (not yet turned into products).
 *  - The two are shown side by side and added for the combined total. Turning a lot into products moves weight from
 *    "combined" to "itemised" without changing the total, so nothing is ever counted twice.
 *  - Fine weight = net weight × purity %, rounded per piece for products (as supplier purchases do) and per lot for combined stock.
 */
export interface ItemisedGroup { branchId: string; metal: string; karat?: number; purityPct: number; categoryId: string; netMg: number; grossMg: number; qty: number }
export interface LotRow { branchId: string; metal: string; karat?: number; purityPct: number; categoryId: string; remainingPieces: number; remainingNetMg: number; remainingGrossMg?: number | null }
export interface OversoldRow { branchId: string; pieces: number; items: number }
export interface RawRow { branchId: string; metal: string; netMg: number; fineMg: number }
export interface KarigarHeldRow { branchId: string; metal: string; netMg: number; fineMg: number }
export interface SummaryInput { branches: { id: string; name: string }[]; itemised: ItemisedGroup[]; lots: LotRow[]; oversold: OversoldRow[]; raw: RawRow[]; karigar?: KarigarHeldRow[]; categoryNames: Map<string, string> }

interface Bucket { pieces: number; netMg: number; grossMg: number; fineMg: number }
const empty = (): Bucket => ({ pieces: 0, netMg: 0, grossMg: 0, fineMg: 0 });
const add = (a: Bucket, b: Bucket) => { a.pieces += b.pieces; a.netMg += b.netMg; a.grossMg += b.grossMg; a.fineMg += b.fineMg; };
type Key = 'GOLD22' | 'GOLD18' | 'GOLD24' | 'SILVER' | 'OTHER';
const KEYS: Key[] = ['GOLD22', 'GOLD18', 'GOLD24', 'SILVER', 'OTHER'];
const keyOf = (metal: string, karat?: number): Key => (metal === 'GOLD' ? (karat === 22 ? 'GOLD22' : karat === 18 ? 'GOLD18' : 'GOLD24') : metal === 'SILVER' ? 'SILVER' : 'OTHER');
const fine = (net: number, pct: number) => Math.round((net * pct) / 100);

const part = (itemised: Bucket, bulk: Bucket) => ({
  pieces: itemised.pieces + bulk.pieces, netMg: itemised.netMg + bulk.netMg, fineMg: itemised.fineMg + bulk.fineMg,
  itemisedPieces: itemised.pieces, itemisedNetMg: itemised.netMg, bulkPieces: bulk.pieces, bulkNetMg: bulk.netMg,
});

class Acc {
  itemised: Record<Key, Bucket> = { GOLD22: empty(), GOLD18: empty(), GOLD24: empty(), SILVER: empty(), OTHER: empty() };
  bulk: Record<Key, Bucket> = { GOLD22: empty(), GOLD18: empty(), GOLD24: empty(), SILVER: empty(), OTHER: empty() };
  bulkLots = 0;
  cats = new Map<string, { itemised: Bucket; bulk: Bucket }>();
  oversold = { pieces: 0, items: 0 };
  oldMetal = { gold: { netMg: 0, fineMg: 0 }, silver: { netMg: 0, fineMg: 0 } };
  /** Metal that is with karigars: its own stock, shown beside the shop's and never added to it. */
  withKarigars = { gold: { netMg: 0, fineMg: 0 }, silver: { netMg: 0, fineMg: 0 } };

  private cat(id: string) { let c = this.cats.get(id); if (!c) { c = { itemised: empty(), bulk: empty() }; this.cats.set(id, c); } return c; }
  addItemised(g: ItemisedGroup) {
    const b: Bucket = { pieces: g.qty, netMg: g.qty * g.netMg, grossMg: g.qty * g.grossMg, fineMg: g.metal === 'DIAMOND' ? 0 : g.qty * fine(g.netMg, g.purityPct) };
    add(this.itemised[keyOf(g.metal, g.karat)], b); add(this.cat(g.categoryId).itemised, b);
  }
  addLot(l: LotRow) {
    const b: Bucket = { pieces: l.remainingPieces, netMg: l.remainingNetMg, grossMg: l.remainingGrossMg ?? 0, fineMg: fine(l.remainingNetMg, l.purityPct) };
    add(this.bulk[keyOf(l.metal, l.karat)], b); add(this.cat(l.categoryId).bulk, b); this.bulkLots++;
  }
  merge(o: Acc) {
    for (const k of KEYS) { add(this.itemised[k], o.itemised[k]); add(this.bulk[k], o.bulk[k]); }
    this.bulkLots += o.bulkLots; this.oversold.pieces += o.oversold.pieces; this.oversold.items += o.oversold.items;
    for (const m of ['gold', 'silver'] as const) { this.oldMetal[m].netMg += o.oldMetal[m].netMg; this.oldMetal[m].fineMg += o.oldMetal[m].fineMg; this.withKarigars[m].netMg += o.withKarigars[m].netMg; this.withKarigars[m].fineMg += o.withKarigars[m].fineMg; }
    for (const [id, c] of o.cats) { const t = this.cat(id); add(t.itemised, c.itemised); add(t.bulk, c.bulk); }
  }
  kpis() {
    const g = (k: Key) => part(this.itemised[k], this.bulk[k]);
    const all = empty(), allB = empty(), allI = empty();
    for (const k of KEYS) { add(allI, this.itemised[k]); add(allB, this.bulk[k]); }
    add(all, allI); add(all, allB);
    const fineGold = (['GOLD22', 'GOLD18', 'GOLD24'] as Key[]).reduce((s, k) => s + this.itemised[k].fineMg + this.bulk[k].fineMg, 0);
    return {
      gold22: g('GOLD22'), gold18: g('GOLD18'), gold24: g('GOLD24'), silver: g('SILVER'),
      fineGoldMg: fineGold, fineSilverMg: this.itemised.SILVER.fineMg + this.bulk.SILVER.fineMg,
      total: { pieces: all.pieces, netMg: all.netMg, grossMg: all.grossMg },
      itemised: { pieces: allI.pieces, netMg: allI.netMg, grossMg: allI.grossMg }, combined: { pieces: allB.pieces, netMg: allB.netMg, lots: this.bulkLots },
    };
  }
  categories(names: Map<string, string>) {
    return [...this.cats].map(([id, c]) => ({ categoryId: id, name: names.get(id) ?? 'Unknown', ...part(c.itemised, c.bulk), grossMg: c.itemised.grossMg + c.bulk.grossMg }))
      .sort((a, b) => b.netMg - a.netMg);
  }
}

export function buildStockSummary(i: SummaryInput) {
  const perBranch = new Map<string, Acc>(i.branches.map(b => [b.id, new Acc()]));
  const A = (id: string) => perBranch.get(id);
  for (const g of i.itemised) A(g.branchId)?.addItemised(g);
  for (const l of i.lots) A(l.branchId)?.addLot(l);
  for (const o of i.oversold) { const a = A(o.branchId); if (a) { a.oversold.pieces += o.pieces; a.oversold.items += o.items; } }
  for (const k of i.karigar ?? []) { const a = A(k.branchId); if (a) { const m = k.metal === 'GOLD' ? a.withKarigars.gold : a.withKarigars.silver; m.netMg += k.netMg; m.fineMg += k.fineMg; } }
  for (const r of i.raw) { const a = A(r.branchId); if (a) { const m = r.metal === 'GOLD' ? a.oldMetal.gold : a.oldMetal.silver; m.netMg += r.netMg; m.fineMg += r.fineMg; } }
  const total = new Acc();
  for (const a of perBranch.values()) total.merge(a);
  return {
    branches: i.branches.map(b => { const a = perBranch.get(b.id)!; return { branchId: b.id, name: b.name, kpis: a.kpis(), categories: a.categories(i.categoryNames), oversold: a.oversold, oldMetal: a.oldMetal, withKarigars: a.withKarigars }; }),
    totals: { kpis: total.kpis(), categories: total.categories(i.categoryNames), oversold: total.oversold, oldMetal: total.oldMetal, withKarigars: total.withKarigars },
  };
}
