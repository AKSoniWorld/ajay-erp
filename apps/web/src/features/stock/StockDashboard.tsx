import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { grams } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { inputCls } from '@/components/ui/Field';

const Card = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">{label}</div><div className="mt-1 text-xl font-semibold num">{value}</div>{sub && <div className="mt-1 text-xs text-muted">{sub}</div>}</div>);

/** Branch stock dashboard: gold by purity, fine gold, silver, category-wise stock, and a branch comparison. Jewellery in stock and combined (not yet itemised) stock are shown apart and added. */
export function StockDashboard() {
  const { data: branches } = useBranches();
  const [branchId, setBranch] = useState(''), [metal, setMetal] = useState(''), [karat, setKarat] = useState(''), [categoryId, setCategory] = useState('');
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000 });
  const sum = useQuery({ queryKey: ['stock-summary', branchId, metal, karat, categoryId], queryFn: () => api<any>('/inventory/summary', { query: { branchId: branchId || undefined, metal: metal || undefined, karat: karat || undefined, categoryId: categoryId || undefined } }) });
  const d = sum.data, many = (d?.branches?.length ?? 0) > 1, v = d ? (many ? d.totals : d.branches[0]) : null, k = v?.kpis;
  const sel = `${inputCls} mt-1`;
  const split = (x: any) => `in stock ${grams(x.itemisedNetMg)} · combined ${grams(x.bulkNetMg)}`;
  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap items-end gap-3 text-sm text-muted">
        {(branches?.length ?? 0) > 1 && <label>Branch<select className={sel} value={branchId} onChange={e => setBranch(e.target.value)}><option value="">All branches</option>{branches!.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></label>}
        <label>Metal<select className={sel} value={metal} onChange={e => { setMetal(e.target.value); if (e.target.value === 'SILVER') setKarat(''); }}><option value="">All</option><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></label>
        <label>Purity<select className={sel} value={karat} disabled={metal === 'SILVER'} onChange={e => setKarat(e.target.value)}><option value="">All</option><option value="22">22K</option><option value="18">18K</option><option value="24">24K</option></select></label>
        <label>Category<select className={sel} value={categoryId} onChange={e => setCategory(e.target.value)}><option value="">All</option>{cats.data?.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></label>
      </div>
      {sum.isError && <p className="text-sm text-danger" role="alert">{(sum.error as Error).message}</p>}
      {!d && !sum.isError && <p className="text-sm text-muted">Loading…</p>}

      {d && k && <>
        <h2 className="font-medium">{many ? 'All branches together' : d.branches[0].name}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="22K gold" value={grams(k.gold22.netMg)} sub={`${k.gold22.pieces} pieces · ${split(k.gold22)}`} />
          <Card label="18K gold" value={grams(k.gold18.netMg)} sub={`${k.gold18.pieces} pieces · ${split(k.gold18)}`} />
          <Card label="Fine gold (all karats)" value={grams(k.fineGoldMg)} sub={k.gold24.netMg ? `incl. 24K ${grams(k.gold24.netMg)}` : 'net weight × purity'} />
          <Card label="Silver" value={grams(k.silver.netMg)} sub={`${k.silver.pieces} pieces · fine ${grams(k.fineSilverMg)}`} />
        </div>
        <div className="rounded-lg border border-line bg-paper p-4 text-sm">
          <div className="font-medium">Overall</div>
          <div className="mt-1 grid gap-2 sm:grid-cols-3">
            <div><span className="text-muted">All pieces</span><div className="num text-lg font-semibold">{k.total.pieces}</div></div>
            <div><span className="text-muted">All net weight</span><div className="num text-lg font-semibold">{grams(k.total.netMg)}</div></div>
            <div><span className="text-muted">Of which</span><div className="text-xs">In stock as items: {k.itemised.pieces} pcs · {grams(k.itemised.netMg)}<br />Combined, not yet itemised: {k.combined.pieces} pcs · {grams(k.combined.netMg)} ({k.combined.lots} lot{k.combined.lots === 1 ? '' : 's'})</div></div>
          </div>
        </div>
        {v.oversold.pieces > 0 && <p className="rounded border border-warn px-3 py-2 text-sm text-warn" role="status">{v.oversold.items} item{v.oversold.items === 1 ? '' : 's'} show negative stock ({v.oversold.pieces} pieces oversold). They are not subtracted from the figures above — count them.</p>}

        <div>
          <h3 className="text-sm font-medium">By category</h3>
          <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Category</th><th className="p-3 text-right font-medium">Pieces</th><th className="p-3 text-right font-medium">Net weight</th><th className="p-3 text-right font-medium">In stock</th><th className="p-3 text-right font-medium">Combined</th></tr></thead>
            <tbody>{v.categories.map((c: any) => <tr key={c.categoryId} className="border-b border-line last:border-0"><td className="p-3 font-medium">{c.name}</td><td className="p-3 text-right num">{c.pieces}</td><td className="p-3 text-right num">{grams(c.netMg)}</td><td className="p-3 text-right num text-muted">{c.itemisedPieces} · {grams(c.itemisedNetMg)}</td><td className="p-3 text-right num text-muted">{c.bulkPieces} · {grams(c.bulkNetMg)}</td></tr>)}
              {v.categories.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No stock matches.</td></tr>}</tbody></table></div>
        </div>

        {many && <div>
          <h3 className="text-sm font-medium">Branch comparison</h3>
          <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Branch</th><th className="p-3 text-right font-medium">22K</th><th className="p-3 text-right font-medium">18K</th><th className="p-3 text-right font-medium">Fine gold</th><th className="p-3 text-right font-medium">Silver</th><th className="p-3 text-right font-medium">Pieces</th><th className="p-3 text-right font-medium">Combined</th></tr></thead>
            <tbody>{[...d.branches, { branchId: 'all', name: 'Total', kpis: d.totals.kpis }].map((b: any) => <tr key={b.branchId} className={`border-b border-line last:border-0 ${b.branchId === 'all' ? 'font-semibold' : ''}`}>
              <td className="p-3">{b.name}</td><td className="p-3 text-right num">{grams(b.kpis.gold22.netMg)}</td><td className="p-3 text-right num">{grams(b.kpis.gold18.netMg)}</td><td className="p-3 text-right num">{grams(b.kpis.fineGoldMg)}</td><td className="p-3 text-right num">{grams(b.kpis.silver.netMg)}</td><td className="p-3 text-right num">{b.kpis.total.pieces}</td><td className="p-3 text-right num text-muted">{grams(b.kpis.combined.netMg)}</td></tr>)}</tbody></table></div>
        </div>}

        {(v.withKarigars.gold.fineMg !== 0 || v.withKarigars.silver.fineMg !== 0) && <div className="rounded-lg border border-line bg-paper p-4 text-sm">
          <div className="font-medium">Metal with karigars <span className="text-xs font-normal text-muted">(their own stock — not counted above)</span></div>
          <div className="mt-1 text-muted">Gold {grams(v.withKarigars.gold.fineMg)} fine ({grams(v.withKarigars.gold.netMg)} as given) &nbsp;|&nbsp; Silver {grams(v.withKarigars.silver.fineMg)} fine ({grams(v.withKarigars.silver.netMg)} as given)</div>
        </div>}
        <div className="rounded-lg border border-line bg-paper p-4 text-sm">
          <div className="font-medium">Old metal on hand <span className="text-xs font-normal text-muted">(from exchanges — not counted above)</span></div>
          <div className="mt-1 text-muted">Gold {grams(v.oldMetal.gold.netMg)} net · {grams(v.oldMetal.gold.fineMg)} fine &nbsp;|&nbsp; Silver {grams(v.oldMetal.silver.netMg)} net · {grams(v.oldMetal.silver.fineMg)} fine</div>
        </div>
      </>}
    </div>);
}
