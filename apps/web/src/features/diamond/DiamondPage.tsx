import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { formatINR, grams, rupeesToPaise, todayIST, monthStartIST } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { num } from '@/features/pos/types';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const SHAPES = ['ROUND', 'PRINCESS', 'OVAL', 'PEAR', 'MARQUISE', 'EMERALD', 'CUSHION', 'HEART', 'RADIANT', 'OTHER'];
const COLOURS = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N-Z', 'FANCY'], CLARITIES = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1', 'I2', 'I3'], CUTS = ['EX', 'VG', 'G', 'F', 'P'], LABS = ['NONE', 'IGI', 'GIA', 'HRD', 'SGL', 'OTHER'];
const STATUS: Record<string, string> = { IN_STOCK: 'In stock', SET: 'Set in jewellery', SOLD: 'Sold', VOID: 'Void' };
const ct = (h: number) => `${(h / 100).toFixed(2)} ct`;
const Opt = ({ list, blank }: { list: string[]; blank?: string }) => <>{blank !== undefined && <option value="">{blank}</option>}{list.map(x => <option key={x} value={x}>{x}</option>)}</>;

/** Diamond jewellery: the stone register, the jewellery set with those stones, and the margin on what was sold. */
export function DiamondPage() {
  const [tab, setTab] = useState<'stones' | 'jewellery' | 'summary'>('stones');
  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="font-display text-2xl">Diamonds</h1>
      <p className="text-sm text-muted">Keep every diamond with its grading and certificate, set stones into jewellery, and sell the finished piece from the normal bill. The gold is priced at the day's rate; the stones at the value you set.</p>
      <div role="tablist" className="mt-4 flex gap-1 border-b border-line">
        {([['stones', 'Stones'], ['jewellery', 'Diamond jewellery'], ['summary', 'Summary']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-gold font-medium' : 'border-transparent text-muted'}`}>{l}</button>)}
      </div>
      {tab === 'stones' ? <Stones /> : tab === 'jewellery' ? <Jewellery /> : <Summary />}
    </div>);
}

function Stones() {
  const branch = useActiveBranch(), qc = useQueryClient();
  const [status, setStatus] = useState('IN_STOCK'), [shape, setShape] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(1), [adding, setAdding] = useState(false), [pricing, setPricing] = useState<any>(null);
  const list = useQuery({ queryKey: ['stones', branch?._id, status, shape, q, page], enabled: !!branch, queryFn: () => api<any>('/diamonds/stones', { query: { branchId: branch!._id, status: status || undefined, shape: shape || undefined, q: q || undefined, page, limit: 25 } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['stones'] }); qc.invalidateQueries({ queryKey: ['diamond-summary'] }); setAdding(false); setPricing(null); };
  const voidS = useMutation({ mutationFn: (id: string) => api(`/diamonds/stones/${id}/void`, { body: { reason: 'Entered by mistake' } }), onSuccess: refresh });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 25));
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end gap-3 text-sm text-muted">
        <label>Show<select className={`${inputCls} ml-2`} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Shape<select className={`${inputCls} ml-2`} value={shape} onChange={e => { setShape(e.target.value); setPage(1); }}><Opt list={SHAPES} blank="All" /></select></label>
        <Input className="max-w-[12rem]" placeholder="Stone or certificate no." value={q} onChange={e => { setQ(e.target.value); setPage(1); }} />
        <div className="ml-auto"><Button variant="primary" onClick={() => setAdding(true)}>Add stone</Button></div>
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Stone</th><th className="p-3 font-medium">Grading</th><th className="p-3 font-medium">Certificate</th><th className="p-3 text-right font-medium">Cost</th><th className="p-3 text-right font-medium">Selling value</th><th className="p-3 font-medium">Status</th><th className="p-3" /></tr></thead>
        <tbody>{(list.data?.items ?? []).map((s: any) => (
          <tr key={s._id} className="border-b border-line last:border-0">
            <td className="p-3 font-medium">{s.stoneNo}<div className="text-xs font-normal text-muted">{s.kind === 'GEMSTONE' ? s.gemName : 'Diamond'} · {s.shape.toLowerCase()} · {ct(s.caratHundredths)}</div></td>
            <td className="p-3">{[s.colour, s.clarity, s.cut && `cut ${s.cut}`].filter(Boolean).join(' · ') || '—'}</td><td className="p-3">{s.certNo ? `${s.lab !== 'NONE' ? s.lab + ' ' : ''}${s.certNo}` : '—'}</td>
            <td className="p-3 text-right num">{formatINR(s.costPaise)}</td><td className="p-3 text-right num">{formatINR(s.pricePaise)}</td>
            <td className="p-3 text-xs">{STATUS[s.status]}{s.status === 'SOLD' && s.invoiceNumber && <div><Link className="underline" to={`/invoices/${s.invoiceId}`}>{s.invoiceNumber}</Link></div>}</td>
            <td className="p-3 text-right whitespace-nowrap">{(s.status === 'IN_STOCK' || s.status === 'SET') && <Button variant="ghost" onClick={() => setPricing(s)}>Re-price</Button>}{s.status === 'IN_STOCK' && <Button variant="ghost" onClick={() => voidS.mutate(s._id)}>Void</Button>}</td></tr>))}
          {list.data && list.data.items.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted">No stones here.</td></tr>}</tbody></table></div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      {adding && branch && <AddStone branchId={branch._id} onClose={() => setAdding(false)} onDone={refresh} />}
      {pricing && <Reprice stone={pricing} onClose={() => setPricing(null)} onDone={refresh} />}
    </div>);
}

function AddStone({ branchId, onClose, onDone }: { branchId: string; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState('DIAMOND'), [gem, setGem] = useState(''), [shape, setShape] = useState('ROUND'), [carat, setCarat] = useState(''), [colour, setColour] = useState(''), [clarity, setClarity] = useState(''), [cut, setCut] = useState(''), [lab, setLab] = useState('NONE'), [cert, setCert] = useState('');
  const [cost, setCost] = useState(''), [price, setPrice] = useState(''), [copies, setCopies] = useState('1'), [note, setNote] = useState('');
  const hundredths = Math.round(num(carat) * 100), n = Math.max(1, Math.round(num(copies)));
  const m = useSaveOnce({ path: '/diamonds/stones', body: () => ({ branchId, kind, ...(kind === 'GEMSTONE' && { gemName: gem }), shape, caratHundredths: hundredths, ...(colour && { colour }), ...(clarity && { clarity }), ...(cut && { cut }), lab, ...(cert && { certNo: cert }),
    costPaise: rupeesToPaise(num(cost)), pricePaise: rupeesToPaise(num(price)), ...(n > 1 && { copies: n }), ...(note && { note }) }), text: () => `${n > 1 ? `${n} stones` : 'Stone'}: ${kind === 'GEMSTONE' ? gem : 'diamond'} ${(hundredths / 100).toFixed(2)} ct`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Add a stone" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Add a stone" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3"><Field label="Type"><select className={inputCls} value={kind} onChange={e => setKind(e.target.value)}><option value="DIAMOND">Diamond</option><option value="GEMSTONE">Coloured stone</option></select></Field>
        {kind === 'GEMSTONE' ? <Field label="Which stone"><Input value={gem} onChange={e => setGem(e.target.value)} placeholder="Ruby, emerald…" /></Field> : <div />}</div>
      <div className="grid grid-cols-2 gap-3"><Field label="Shape"><select className={inputCls} value={shape} onChange={e => setShape(e.target.value)}><Opt list={SHAPES} /></select></Field><Field label="Weight (carat)" hint="e.g. 0.45"><Input autoFocus inputMode="decimal" value={carat} onChange={e => setCarat(e.target.value)} /></Field></div>
      <div className="grid grid-cols-3 gap-3"><Field label="Colour"><select className={inputCls} value={colour} onChange={e => setColour(e.target.value)}><Opt list={COLOURS} blank="—" /></select></Field><Field label="Clarity"><select className={inputCls} value={clarity} onChange={e => setClarity(e.target.value)}><Opt list={CLARITIES} blank="—" /></select></Field><Field label="Cut"><select className={inputCls} value={cut} onChange={e => setCut(e.target.value)}><Opt list={CUTS} blank="—" /></select></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Certificate by"><select className={inputCls} value={lab} onChange={e => setLab(e.target.value)}><Opt list={LABS} /></select></Field><Field label="Certificate number"><Input disabled={n > 1 || lab === 'NONE'} value={cert} onChange={e => setCert(e.target.value)} /></Field></div>
      <div className="grid grid-cols-3 gap-3"><Field label="Cost ₹ (each)"><Input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} /></Field><Field label="Selling value ₹ (each)"><Input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field><Field label="How many" hint="same grading"><Input inputMode="numeric" value={copies} onChange={e => setCopies(e.target.value.replace(/\D/g, ''))} /></Field></div>
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={hundredths < 1 || num(price) < 1 || cost === '' || (kind === 'GEMSTONE' && !gem.trim()) || (lab !== 'NONE' && n === 1 && cert !== '' && cert.length < 4)} onClick={() => m.mutate()}>Save {n > 1 ? `${n} stones` : 'stone'}</Button>
    </Modal>);
}

function Reprice({ stone, onClose, onDone }: { stone: any; onClose: () => void; onDone: () => void }) {
  const [price, setPrice] = useState(String(stone.pricePaise / 100));
  const m = useMutation({ mutationFn: () => api(`/diamonds/stones/${stone._id}/price`, { method: 'PATCH', body: { pricePaise: rupeesToPaise(num(price)) } }), onSuccess: onDone });
  return (
    <Modal title={`Re-price ${stone.stoneNo}`} onClose={onClose}>
      <p className="text-sm text-muted">{stone.status === 'SET' ? 'This stone is set in a piece: the piece\'s price changes with it.' : 'The value the stone is sold for.'}</p>
      <Field label="Selling value ₹"><Input autoFocus inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={num(price) < 1} onClick={() => m.mutate()}>Save</Button>
    </Modal>);
}

function Jewellery() {
  const branch = useActiveBranch(), qc = useQueryClient(), [status, setStatus] = useState('ACTIVE'), [building, setBuilding] = useState(false), [apart, setApart] = useState<any>(null);
  const list = useQuery({ queryKey: ['dj', branch?._id, status], enabled: !!branch, queryFn: () => api<any>('/diamonds/jewellery', { query: { branchId: branch!._id, status: status || undefined, limit: 50 } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['dj'] }); qc.invalidateQueries({ queryKey: ['stones'] }); qc.invalidateQueries({ queryKey: ['stock'] }); qc.invalidateQueries({ queryKey: ['diamond-summary'] }); setBuilding(false); setApart(null); };
  return (
    <div className="mt-4">
      <div className="flex items-center gap-3 text-sm text-muted"><label>Show<select className={`${inputCls} ml-2`} value={status} onChange={e => setStatus(e.target.value)}><option value="ACTIVE">Pieces</option><option value="DISMANTLED">Taken apart</option><option value="">All</option></select></label><div className="ml-auto"><Button variant="primary" onClick={() => setBuilding(true)}>Set stones into new jewellery</Button></div></div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Piece</th><th className="p-3 font-medium">Stones</th><th className="p-3 text-right font-medium">Stone value</th><th className="p-3 font-medium">Status</th><th className="p-3" /></tr></thead>
        <tbody>{(list.data?.items ?? []).map((j: any) => (
          <tr key={j._id} className="border-b border-line last:border-0 align-top"><td className="p-3 font-medium">{j.product?.name}<div className="text-xs font-normal text-muted">{j.product?.sku} · {j.product?.metal === 'GOLD' ? `${j.product.karat}K` : 'silver'} · net {grams(j.product?.netMg ?? 0)}{j.designNo && ` · design ${j.designNo}`}</div></td>
            <td className="p-3">{j.summary}</td><td className="p-3 text-right num">{formatINR(j.stoneValuePaise)}<div className="text-xs text-muted">cost {formatINR(j.stoneCostPaise)}</div></td>
            <td className="p-3 text-xs">{j.status === 'DISMANTLED' ? 'Taken apart' : j.sold ? 'Sold' : 'In stock'}</td>
            <td className="p-3 text-right">{j.status === 'ACTIVE' && !j.sold && <Button variant="ghost" onClick={() => setApart(j)}>Take apart</Button>}</td></tr>))}
          {list.data && list.data.items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No diamond jewellery yet.</td></tr>}</tbody></table></div>
      {building && branch && <Build branchId={branch._id} onClose={() => setBuilding(false)} onDone={refresh} />}
      {apart && <Apart piece={apart} onClose={() => setApart(null)} onDone={refresh} />}
    </div>);
}

function Build({ branchId, onClose, onDone }: { branchId: string; onClose: () => void; onDone: () => void }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000 });
  const free = useQuery({ queryKey: ['stones', 'free', branchId], queryFn: () => api<any>('/diamonds/stones', { query: { branchId, status: 'IN_STOCK', limit: 100 } }) });
  const [name, setName] = useState(''), [cat, setCat] = useState(''), [sub, setSub] = useState(''), [metal, setMetal] = useState('GOLD'), [karat, setKarat] = useState('18'), [purity, setPurity] = useState('92.5'), [gross, setGross] = useState(''), [net, setNet] = useState('');
  const [mType, setMType] = useState('PER_GRAM'), [mValue, setMValue] = useState(''), [design, setDesign] = useState(''), [huid, setHuid] = useState(false), [pick, setPick] = useState<string[]>([]);
  const subs: any[] = cats.data?.find(c => c._id === cat)?.children ?? [], chosen = (free.data?.items ?? []).filter((s: any) => pick.includes(s._id));
  const value = chosen.reduce((t: number, s: any) => t + s.pricePaise, 0), cost = chosen.reduce((t: number, s: any) => t + s.costPaise, 0);
  const m = useMutation({ mutationFn: () => api('/diamonds/jewellery', { body: { branchId, name: name.trim(), categoryId: cat, ...(sub && { subcategoryId: sub }), metal, ...(metal === 'GOLD' ? { karat: Number(karat) } : { purityPct: num(purity) }), grossMg: mgOf(gross), netMg: mgOf(net || gross),
    makingType: mType, makingValue: rupeesToPaise(num(mValue)), stoneIds: pick, ...(design && { designNo: design }), huidRequired: huid } }), onSuccess: onDone });
  const toggle = (id: string) => setPick(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  return (
    <Modal title="Set stones into new jewellery" onClose={onClose}>
      <Field label="Name"><Input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Solitaire ring" /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Category"><select className={inputCls} value={cat} onChange={e => { setCat(e.target.value); setSub(''); }}><option value="">Choose…</option>{cats.data?.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>
        <Field label="Sub-category (optional)"><select className={inputCls} value={sub} onChange={e => setSub(e.target.value)}><option value="">None</option>{subs.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}</select></Field></div>
      <div className="grid grid-cols-3 gap-3"><Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
        {metal === 'GOLD' ? <Field label="Purity"><select className={inputCls} value={karat} onChange={e => setKarat(e.target.value)}><option value="18">18K</option><option value="22">22K</option><option value="24">24K</option></select></Field> : <Field label="Purity %"><Input value={purity} onChange={e => setPurity(e.target.value)} /></Field>}
        <Field label="Design no."><Input value={design} onChange={e => setDesign(e.target.value)} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Gross weight (g)" hint="with the stones"><Input inputMode="decimal" value={gross} onChange={e => setGross(e.target.value)} /></Field><Field label="Metal weight (g)" hint="net"><Input inputMode="decimal" value={net} onChange={e => setNet(e.target.value)} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Making charge"><select className={inputCls} value={mType} onChange={e => setMType(e.target.value)}><option value="PER_GRAM">₹ per gram</option><option value="FLAT">Fixed ₹</option><option value="PERCENT">% of metal</option></select></Field><Field label="Making value"><Input inputMode="decimal" value={mValue} onChange={e => setMValue(e.target.value)} /></Field></div>
      <div><div className="text-sm font-medium">Stones to set ({pick.length} chosen)</div>
        <ul className="mt-1 max-h-48 divide-y divide-line overflow-auto rounded border border-line text-sm">{(free.data?.items ?? []).map((s: any) => (
          <li key={s._id}><label className="flex cursor-pointer items-center gap-3 p-2 hover:bg-gold-wash"><input type="checkbox" checked={pick.includes(s._id)} onChange={() => toggle(s._id)} /><span className="flex-1">{s.stoneNo} · {s.shape.toLowerCase()} {ct(s.caratHundredths)} {[s.colour, s.clarity].filter(Boolean).join('/')}</span><span className="num">{formatINR(s.pricePaise)}</span></label></li>))}
          {free.data && free.data.items.length === 0 && <li className="p-4 text-center text-muted">No free stones. Add stones first.</li>}</ul></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={huid} onChange={e => setHuid(e.target.checked)} />Make HUID compulsory on the bill for this piece</label>
      <p className="text-sm text-muted">Stones: value {formatINR(value)} (cost {formatINR(cost)}). The gold and making charge are added when it is billed.</p>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={name.trim().length < 2 || !cat || mgOf(gross) < 1 || pick.length < 1 || (net !== '' && mgOf(net) > mgOf(gross))} onClick={() => m.mutate()}>Make the piece</Button>
    </Modal>);
}

function Apart({ piece, onClose, onDone }: { piece: any; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api(`/diamonds/jewellery/${piece.productId}/dismantle`, { body: { reason } }), onSuccess: onDone });
  return (
    <Modal title={`Take apart ${piece.product?.name}`} onClose={onClose}>
      <p className="text-sm text-muted">The piece leaves stock and its {piece.stones.length} stone(s) go back to the register. Only possible while the piece is unsold.</p>
      <Field label="Reason"><Input autoFocus value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="danger" className="w-full" busy={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>Take apart</Button>
    </Modal>);
}

function Summary() {
  const branch = useActiveBranch(), [from, setFrom] = useState(monthStartIST()), [to, setTo] = useState(todayIST());
  const q = useQuery({ queryKey: ['diamond-summary', branch?._id, from, to], enabled: !!branch, queryFn: () => api<any>('/diamonds/summary', { query: { branchId: branch!._id, from, to } }) });
  const r = q.data;
  return (
    <div className="mt-4 space-y-5">
      {r && <div className="grid gap-3 sm:grid-cols-3">{(['IN_STOCK', 'SET', 'SOLD'] as const).map(k => (
        <div key={k} className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">{STATUS[k]}</div><div className="mt-1 text-xl font-semibold num">{r.byStatus[k].count} stones</div><div className="text-xs text-muted">{ct(r.byStatus[k].caratHundredths)} · cost {formatINR(r.byStatus[k].costPaise)} · value {formatINR(r.byStatus[k].pricePaise)}</div></div>))}</div>}
      {r && <p className="text-sm text-muted">{r.jewellery.active} diamond pieces, {r.jewellery.dismantled} taken apart.</p>}
      <div className="flex flex-wrap items-end gap-3 text-sm text-muted"><label>Sold from<Input type="date" className="mt-1" value={from} onChange={e => setFrom(e.target.value)} /></label><label>to<Input type="date" className="mt-1" value={to} min={from} onChange={e => setTo(e.target.value)} /></label></div>
      {r && <div className="rounded-lg border border-line bg-paper p-5 text-sm"><div className="font-medium">Stones sold in this period</div>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4"><dt className="text-muted">Stones</dt><dd className="num">{r.soldInPeriod.count}</dd><dt className="text-muted">Carats</dt><dd className="num">{ct(r.soldInPeriod.caratHundredths)}</dd>
          <dt className="text-muted">Cost</dt><dd className="num">{formatINR(r.soldInPeriod.costPaise)}</dd><dt className="text-muted">Sold for</dt><dd className="num">{formatINR(r.soldInPeriod.pricePaise)}</dd><dt className="text-muted">Margin on stones</dt><dd className="num font-semibold">{formatINR(r.soldInPeriod.marginPaise)}</dd></dl></div>}
    </div>);
}
