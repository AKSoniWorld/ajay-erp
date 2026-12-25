import { describe, expect, it } from '@jest/globals';
import { buildStockSummary, SummaryInput } from '../src/modules/stock-dashboard/stock-summary';

const B1 = 'b1', B2 = 'b2', CH = 'chains', RG = 'rings';
const names = new Map([[CH, 'Chains'], [RG, 'Rings']]);
const base = (): SummaryInput => ({
  branches: [{ id: B1, name: 'Main' }, { id: B2, name: 'Second' }],
  itemised: [
    { branchId: B1, metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: CH, netMg: 10_000, grossMg: 10_500, qty: 2 },     // 2 × 10 g 22K chains
    { branchId: B1, metal: 'GOLD', karat: 18, purityPct: 75, categoryId: RG, netMg: 4_000, grossMg: 4_200, qty: 3 },       // 3 × 4 g 18K rings
    { branchId: B1, metal: 'SILVER', purityPct: 92.5, categoryId: CH, netMg: 50_000, grossMg: 52_000, qty: 1 },
    { branchId: B2, metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: CH, netMg: 5_000, grossMg: 5_100, qty: 4 },
  ],
  lots: [{ branchId: B1, metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: CH, remainingPieces: 3, remainingNetMg: 11_000, remainingGrossMg: null }],
  oversold: [{ branchId: B2, pieces: 2, items: 1 }],
  raw: [{ branchId: B1, metal: 'GOLD', netMg: 30_000, fineMg: 27_000 }],
  karigar: [{ branchId: B1, metal: 'GOLD', netMg: 100_000, fineMg: 91_600 }, { branchId: B2, metal: 'SILVER', netMg: 50_000, fineMg: 46_250 }],
  categoryNames: names,
});
const main = (s: ReturnType<typeof buildStockSummary>) => s.branches.find(b => b.branchId === B1)!;

describe('stock dashboard maths', () => {
  it('22K, 18K, fine gold, silver and totals for a branch (itemised + combined)', () => {
    const k = main(buildStockSummary(base())).kpis;
    expect(k.gold22).toMatchObject({ pieces: 5, netMg: 31_000, itemisedNetMg: 20_000, bulkNetMg: 11_000, bulkPieces: 3 });
    expect(k.gold18).toMatchObject({ pieces: 3, netMg: 12_000, bulkNetMg: 0 });
    expect(k.fineGoldMg).toBe(2 * 9_160 + 11_000 * 0.916 + 3 * 3_000);            // 18,320 + 10,076 + 9,000
    expect(k.silver).toMatchObject({ pieces: 1, netMg: 50_000, fineMg: 46_250 }); expect(k.fineSilverMg).toBe(46_250);
    expect(k.total).toMatchObject({ pieces: 9, netMg: 93_000 });      // 6 itemised + 3 in the combined lot
    expect(k.itemised).toMatchObject({ pieces: 6, netMg: 82_000 }); expect(k.combined).toMatchObject({ pieces: 3, netMg: 11_000, lots: 1 });
  });

  it('category-wise pieces and weight, with itemised and combined shown apart', () => {
    const c = main(buildStockSummary(base())).categories;
    expect(c.find(x => x.name === 'Chains')).toMatchObject({ pieces: 2 + 1 + 3, netMg: 20_000 + 50_000 + 11_000, itemisedPieces: 3, bulkPieces: 3, bulkNetMg: 11_000 });
    expect(c.find(x => x.name === 'Rings')).toMatchObject({ pieces: 3, netMg: 12_000 });
  });

  it('turning a lot into products moves weight from combined to itemised — the total never changes', () => {
    const before = buildStockSummary(base()), after = base();
    after.lots[0] = { ...after.lots[0], remainingPieces: 1, remainingNetMg: 3_700 };                         // 2 pieces (7.3 g) left the lot…
    after.itemised.push({ branchId: B1, metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: CH, netMg: 3_650, grossMg: 3_650, qty: 2 });   // …and became 2 products
    const a = main(buildStockSummary(after)).kpis, b = main(before).kpis;
    expect(a.gold22.pieces).toBe(b.gold22.pieces); expect(a.gold22.netMg).toBe(b.gold22.netMg);
    expect(a.gold22.bulkNetMg).toBe(3_700); expect(a.gold22.itemisedNetMg).toBe(27_300);
  });

  it('each branch is separate; the overall total adds them; admins can compare', () => {
    const s = buildStockSummary(base());
    expect(s.branches.find(b => b.branchId === B2)!.kpis.gold22).toMatchObject({ pieces: 4, netMg: 20_000, bulkPieces: 0 });
    expect(s.totals.kpis.gold22).toMatchObject({ pieces: 9, netMg: 51_000 });
    expect(s.totals.categories.find(c => c.name === 'Chains')!.pieces).toBe(10);
  });

  it('oversold items are reported apart and never reduce real stock; old metal is its own card', () => {
    const s = buildStockSummary(base());
    expect(s.branches.find(b => b.branchId === B2)!.oversold).toEqual({ pieces: 2, items: 1 });
    expect(s.branches.find(b => b.branchId === B2)!.kpis.gold22.pieces).toBe(4);
    expect(main(s).oldMetal.gold).toEqual({ netMg: 30_000, fineMg: 27_000 }); expect(main(s).kpis.total.netMg).toBe(93_000);   // old metal not in jewellery totals
  });

  it('metal with karigars is its own stock: shown beside the shop\'s, never added to it', () => {
    const s = buildStockSummary(base());
    expect(main(s).withKarigars).toEqual({ gold: { netMg: 100_000, fineMg: 91_600 }, silver: { netMg: 0, fineMg: 0 } }); expect(s.totals.withKarigars).toEqual({ gold: { netMg: 100_000, fineMg: 91_600 }, silver: { netMg: 50_000, fineMg: 46_250 } });
    expect(main(s).kpis.total.netMg).toBe(93_000); expect(main(s).kpis.fineGoldMg).toBe(2 * 9_160 + 11_000 * 0.916 + 3 * 3_000);              // jewellery totals are unchanged
  });

  it('rows for a branch that is not in the list (another owner\'s) are ignored', () => {
    const i = base(); i.branches = [{ id: B1, name: 'Main' }];
    const s = buildStockSummary(i);
    expect(s.branches).toHaveLength(1); expect(s.totals.kpis.gold22.pieces).toBe(5);
  });

  it('fine weight rounds per piece like supplier purchases; diamond items count but have no fine weight', () => {
    const i = base(); i.itemised = [{ branchId: B1, metal: 'GOLD', karat: 22, purityPct: 91.6, categoryId: CH, netMg: 3_333, grossMg: 3_400, qty: 3 }, { branchId: B1, metal: 'DIAMOND', purityPct: 100, categoryId: RG, netMg: 1_000, grossMg: 1_100, qty: 2 }]; i.lots = [];
    const k = main(buildStockSummary(i)).kpis;
    expect(k.fineGoldMg).toBe(3 * Math.round(3_333 * 0.916)); expect(k.total.pieces).toBe(5);
  });
});
