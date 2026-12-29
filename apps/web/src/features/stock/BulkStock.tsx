import { GROUP_LABEL, GROUPS, groupsOf, hasPermission } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, grams, rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { num } from '@/features/pos/types';
import { ProductPicker } from '@/features/products/ProductPicker';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const MOVE: Record<string, string> = { OPENING: 'Entered', CONVERT: 'Made into an item', UNDO_CONVERT: 'Item put back', ADJUST: 'Corrected', VARIANCE: 'Leftover written off', VOID: 'Voided' };
const STATUS: Record<string, string> = { OPEN: 'Open', CONSUMED: 'Fully used', VOID: 'Void' };
export const lotLabel = (l: any) => `${l.metal === 'GOLD' ? `${l.karat}K gold` : `Silver ${l.purityPct}%`}${l.categoryName ? ` · ${l.categoryName}` : ''}`;

/** The fields of a combined lot, shared by the Stock page and by a combined line on a purchase. */
export function useLotForm() {
  const [metal, setMetal] = useState<'GOLD' | 'SILVER'>('GOLD'), [karat, setKarat] = useState<22 | 18 | 24>(22), [purity, setPurity] = useState('92.5'), [categoryId, setCategory] = useState('');
  const [pieces, setPieces] = useState(''), [net, setNet] = useState(''), [gross, setGross] = useState(''), [description, setDescription] = useState('');
  const body = () => ({ metal, ...(metal === 'GOLD' ? { karat } : { purityPct: num(purity) }), categoryId, pieces: Math.round(num(pieces)), netMg: mgOf(net), ...(gross.trim() && { grossMg: mgOf(gross) }), ...(description.trim() && { description: description.trim() }) });
  const valid = !!categoryId && Math.round(num(pieces)) >= 1 && mgOf(net) >= 1 && (metal === 'GOLD' || num(purity) > 0) && (!gross.trim() || mgOf(gross) >= mgOf(net));
  const purityPct = metal === 'GOLD' ? (karat === 22 ? 91.6 : karat === 18 ? 75 : 100) : num(purity);
  return { metal, setMetal, karat, setKarat, purity, setPurity, categoryId, setCategory, pieces, setPieces, net, setNet, gross, setGross, description, setDescription, body, valid, purityPct };
}
export function LotFields({ f }: { f: ReturnType<typeof useLotForm> }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000 });
  return (<>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Metal"><select className={inputCls} value={f.metal} onChange={e => f.setMetal(e.target.value as any)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
      {f.metal === 'GOLD'
        ? <Field label="Purity"><select className={inputCls} value={f.karat} onChange={e => f.setKarat(Number(e.target.value) as any)}><option value={22}>22 Karat</option><option value={18}>18 Karat</option><option value={24}>24 Karat</option></select></Field>
        : <Field label="Purity %"><Input inputMode="decimal" value={f.purity} onChange={e => f.setPurity(e.target.value)} /></Field>}
    </div>
    <Field label="Category"><select className={inputCls} value={f.categoryId} onChange={e => f.setCategory(e.target.value)}><option value="">Choose…</option>{cats.data?.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Number of pieces"><Input inputMode="numeric" value={f.pieces} onChange={e => f.setPieces(e.target.value.replace(/\D/g, ''))} /></Field>
      <Field label="Total weight of all pieces (g)" hint="net metal weight"><Input inputMode="decimal" value={f.net} onChange={e => f.setNet(e.target.value)} /></Field>
    </div>
    <Field label="Total gross weight (g, optional)" error={f.gross.trim() && mgOf(f.gross) < mgOf(f.net) ? 'Gross cannot be less than net' : undefined}><Input inputMode="decimal" value={f.gross} onChange={e => f.setGross(e.target.value)} /></Field>
    <Field label="Description (optional)"><Input value={f.description} onChange={e => f.setDescription(e.target.value)} placeholder="e.g. plain chains, 20 inch" /></Field>
  </>);
}

/** Initial inventory in one go: e.g. 3 chains, 22K, 11 g together. Becomes normal stock as individual items are made from it. */
export function NewBulkDialog({ branchId, branchName, onClose, onDone }: { branchId: string; branchName: string; onClose: () => void; onDone: (lot: any) => void }) {
  const f = useLotForm(), [note, setNote] = useState('');
  const save = useSaveOnce({ path: '/bulk-stock', body: () => ({ branchId, ...f.body(), ...(note && { note }) }), text: () => `Combined stock at ${branchName}: ${f.pieces} pieces, ${grams(mgOf(f.net))} ${f.metal.toLowerCase()}`, onSuccess: onDone });
  if (save.unsure) return <UnsureWindow title={`Add combined stock at ${branchName}`} u={save.unsure} onClose={onClose} />;
  return (
    <Modal title={`Add combined stock at ${branchName}`} onClose={onClose}>
      <p className="text-sm text-muted">Enter several pieces together by their total weight. Later, as you create or add the individual items, their pieces and weight are taken out of this entry automatically.</p>
      <LotFields f={f} />
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={!f.valid} onClick={() => save.mutate()}>Save combined stock</Button>
    </Modal>);
}

export function BulkLots({ branchId, branchName }: { branchId: string; branchName: string }) {
  const [status, setStatus] = useState('OPEN'), [openId, setOpenId] = useState('');
  const q = useQuery({ queryKey: ['bulk-stock', branchId, status], enabled: !!branchId, queryFn: () => api<any>('/bulk-stock', { query: { branchId, status: status || undefined, limit: 50 } }) });
  return (
    <div className="mt-3">
      <div className="flex items-center gap-3 text-sm text-muted"><label>Show<select className={`${inputCls} ml-2`} value={status} onChange={e => setStatus(e.target.value)}><option value="OPEN">Open</option><option value="">All</option><option value="CONSUMED">Fully used</option><option value="VOID">Void</option></select></label>
        <span>Combined stock is not on the shelf list or in billing until individual items are made from it.</span></div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Lot</th><th className="p-3 font-medium">What</th><th className="p-3 text-right font-medium">Pieces left</th><th className="p-3 text-right font-medium">Weight left</th><th className="p-3 font-medium">From</th><th className="p-3 font-medium">Status</th></tr></thead>
        <tbody>{(q.data?.items ?? []).map((l: any) => (
          <tr key={l._id} className="cursor-pointer border-b border-line last:border-0 hover:bg-gold-wash" onClick={() => setOpenId(l._id)}>
            <td className="p-3 font-medium">{l.lotNo}<div className="text-xs font-normal text-muted">{dateTimeIST(l.createdAt)}</div></td><td className="p-3">{lotLabel(l)}{l.description && <div className="text-xs text-muted">{l.description}</div>}</td>
            <td className="p-3 text-right num">{l.remainingPieces} <span className="text-muted">of {l.pieces}</span></td><td className="p-3 text-right num">{grams(l.remainingNetMg)} <span className="text-muted">of {grams(l.netMg)}</span></td>
            <td className="p-3 text-xs text-muted">{l.source?.kind === 'PURCHASE' ? 'Supplier purchase' : 'Entered here'}</td><td className="p-3 text-xs">{STATUS[l.status]}</td></tr>))}
          {q.data && q.data.items.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted">No combined stock at {branchName}.</td></tr>}</tbody></table></div>
      {openId && <BulkDetail id={openId} onClose={() => setOpenId('')} />}
    </div>);
}

function BulkDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), canWrite = hasPermission(role, 'inventory.write'), isAdmin = role === 'ADMIN';
  const q = useQuery({ queryKey: ['bulk-lot', id], queryFn: () => api<any>(`/bulk-stock/${id}`) });
  const [dlg, setDlg] = useState<null | 'convert' | 'close' | 'void' | 'adjust' | { undo: string }>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['bulk-lot', id] }); qc.invalidateQueries({ queryKey: ['bulk-stock'] }); qc.invalidateQueries({ queryKey: ['stock'] }); qc.invalidateQueries({ queryKey: ['stock-summary'] }); setDlg(null); };
  const l = q.data;
  if (!l) return <Modal title="Combined stock" onClose={onClose}><p className="text-sm text-muted">{q.isError ? (q.error as Error).message : 'Opening…'}</p></Modal>;
  const untouched = l.status === 'OPEN' && l.remainingPieces === l.pieces && l.remainingNetMg === l.netMg;
  const ops = [...new Set<string>(l.history.filter((h: any) => h.type === 'CONVERT').map((h: any) => h.opId))];
  const undone = new Set(l.history.filter((h: any) => h.type === 'UNDO_CONVERT').map((h: any) => h.opId));
  return (
    <Modal title={l.lotNo} onClose={onClose}>
      <p className="text-sm text-muted">{l.branchName} · {lotLabel(l)} · {STATUS[l.status]}</p>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded border border-line p-3"><div className="text-muted">Pieces left</div><div className="num text-lg font-semibold">{l.remainingPieces} <span className="text-sm font-normal text-muted">of {l.pieces}</span></div></div>
        <div className="rounded border border-line p-3"><div className="text-muted">Weight left</div><div className="num text-lg font-semibold">{grams(l.remainingNetMg)} <span className="text-sm font-normal text-muted">of {grams(l.netMg)}</span></div></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite && l.status === 'OPEN' && l.remainingPieces > 0 && <Button variant="primary" onClick={() => setDlg('convert')}>Add items from this lot</Button>}
        {canWrite && l.status === 'OPEN' && l.remainingPieces === 0 && l.remainingNetMg > 0 && <Button onClick={() => setDlg('close')}>Write off leftover {grams(l.remainingNetMg)}</Button>}
        {isAdmin && l.status !== 'VOID' && <Button variant="ghost" onClick={() => setDlg('adjust')}>Correct</Button>}
        {isAdmin && untouched && <Button variant="ghost" onClick={() => setDlg('void')}>Void</Button>}
      </div>
      <h3 className="text-sm font-medium">History</h3>
      <div className="max-h-72 overflow-auto rounded border border-line"><table className="w-full text-sm"><tbody>{l.history.map((h: any) => (
        <tr key={h._id} className="border-b border-line last:border-0 align-top">
          <td className="p-2 text-xs text-muted whitespace-nowrap">{dateTimeIST(h.at)}</td>
          <td className="p-2">{MOVE[h.type] ?? h.type}{h.sku && <div className="text-xs text-muted">{h.sku} · {h.productName}</div>}{h.note && <div className="text-xs text-muted">{h.note}</div>}</td>
          <td className="p-2 text-right num whitespace-nowrap">{h.pieces > 0 ? '+' : ''}{h.pieces} pcs<div className="text-xs text-muted">{h.netMg > 0 ? '+' : ''}{grams(h.netMg)}</div></td>
          <td className="p-2 text-right text-xs text-muted whitespace-nowrap">left {h.remainingPieces} · {grams(h.remainingNetMg)}</td>
          <td className="p-2 text-right">{isAdmin && h.type === 'CONVERT' && ops.indexOf(h.opId) >= 0 && !undone.has(h.opId) && h === l.history.find((x: any) => x.opId === h.opId && x.type === 'CONVERT') && <button className="text-xs underline" onClick={() => setDlg({ undo: h.opId })}>Undo</button>}</td></tr>))}</tbody></table></div>
      {dlg === 'convert' && <ConvertDialog lot={l} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'close' && <ReasonDialog title="Write off leftover weight" help={`${grams(l.remainingNetMg)} is left after all pieces were itemised (for example polish loss or rounding). It is recorded as a variance.`} action="Write off" url={`/bulk-stock/${id}/close`} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'void' && <ReasonDialog title="Void this combined stock" help="Only possible while nothing has been taken out of it." action="Void" danger url={`/bulk-stock/${id}/void`} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg && typeof dlg === 'object' && 'undo' in dlg && <ReasonDialog title="Undo this conversion" help="The pieces leave branch stock again and return to this lot. Not possible if any were already sold or moved." action="Undo" danger url={`/bulk-stock/${id}/undo`} extra={{ opId: dlg.undo }} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'adjust' && <AdjustDialog lot={l} onClose={() => setDlg(null)} onDone={refresh} />}
    </Modal>);
}

function ReasonDialog({ title, help, action, url, extra, danger, onClose, onDone }: { title: string; help: string; action: string; url: string; extra?: object; danger?: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api(url, { body: { reason, ...extra } }), onSuccess: onDone });
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-sm text-muted">{help}</p>
      <Field label="Reason"><Input autoFocus value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant={danger ? 'danger' : 'primary'} className="w-full" busy={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>{action}</Button>
    </Modal>);
}

function AdjustDialog({ lot, onClose, onDone }: { lot: any; onClose: () => void; onDone: () => void }) {
  const [pieces, setPieces] = useState('0'), [g, setG] = useState('0'), [reason, setReason] = useState('');
  const m = useSaveOnce({ path: `/bulk-stock/${lot._id}/adjust`, body: () => ({ pieces: Math.round(num(pieces)), netMg: mgOf(g), reason }), text: () => `Correction of ${lot.lotNo}: ${pieces} pieces, ${grams(mgOf(g))}: ${reason}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title={`Correct ${lot.lotNo}`} u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={`Correct ${lot.lotNo}`} onClose={onClose}>
      <p className="text-sm text-muted">Left now: {lot.remainingPieces} pieces, {grams(lot.remainingNetMg)}. Enter the change (use − to reduce). It cannot go below zero.</p>
      <div className="grid grid-cols-2 gap-3"><Field label="Pieces (+/−)"><Input inputMode="numeric" value={pieces} onChange={e => setPieces(e.target.value.replace(/[^\d-]/g, ''))} /></Field><Field label="Weight (g, +/−)"><Input inputMode="decimal" value={g} onChange={e => setG(e.target.value)} /></Field></div>
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={reason.trim().length < 3 || (Math.round(num(pieces)) === 0 && mgOf(g) === 0)} onClick={() => m.mutate()}>Save correction</Button>
    </Modal>);
}

interface Row { key: number; mode: 'existing' | 'new'; product?: any; pieces: string; name: string; group: string; sub: string; gross: string; net: string; mType: string; mValue: string }
const blank = (mode: Row['mode']): Row => ({ key: Date.now() + Math.random(), mode, pieces: '1', name: '', group: '', sub: '', gross: '', net: '', mType: 'PER_GRAM', mValue: '' });

/** Make individual items from the lot. One request: their pieces and weight come out of the lot exactly once. */
function ConvertDialog({ lot, onClose, onDone }: { lot: any; onClose: () => void; onDone: () => void }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000 });
  const cat = cats.data?.find(c => c._id === lot.categoryId), ticked = groupsOf(cat?.places, lot.metal), groups = useMemo(() => (ticked.length ? ticked : [...GROUPS]), [ticked.join()]);
  const subsFor = (r: Row): any[] => (cat?.children ?? []).filter((s: any) => !s.places?.length || s.places.includes(`${lot.metal}-${r.group || groups[0]}`));
  const [rows, setRows] = useState<Row[]>([blank('existing')]);
  const upd = (key: number, p: Partial<Row>) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...p } : r)));
  const unit = (r: Row) => (r.mode === 'existing' ? r.product?.netMg ?? 0 : mgOf(r.net || r.gross));
  const mismatch = (p: any) => p.metal !== lot.metal || (lot.metal === 'GOLD' ? p.karat !== lot.karat : Math.abs(p.purityPct - lot.purityPct) > 0.01) || String(p.categoryId) !== String(lot.categoryId);
  const pcs = rows.reduce((s, r) => s + Math.round(num(r.pieces)), 0), wt = rows.reduce((s, r) => s + Math.round(num(r.pieces)) * unit(r), 0);
  const over = pcs > lot.remainingPieces || wt > lot.remainingNetMg;
  const rowOk = (r: Row) => Math.round(num(r.pieces)) >= 1 && (r.mode === 'existing' ? !!r.product && !mismatch(r.product) : r.name.trim().length >= 2 && mgOf(r.gross) >= 1 && (!r.net || mgOf(r.net) <= mgOf(r.gross)) && (!!r.group || groups.length === 1));
  const items = useMemo(() => rows.map(r => r.mode === 'existing' ? { productId: r.product?._id, pieces: Math.round(num(r.pieces)) }
    : { pieces: Math.round(num(r.pieces)), newProduct: { name: r.name.trim(), group: r.group || groups[0], categoryId: lot.categoryId, ...(r.sub && { subcategoryId: r.sub }), metal: lot.metal, ...(lot.metal === 'GOLD' ? { karat: lot.karat } : { purityPct: lot.purityPct }),
        grossMg: mgOf(r.gross), netMg: mgOf(r.net || r.gross), ...(r.mValue.trim() ? { customMaking: true, makingType: r.mType, makingValue: rupeesToPaise(num(r.mValue)) } : { customMaking: false }) } }), [rows, lot, groups]);
  const save = useSaveOnce({ path: `/bulk-stock/${lot._id}/convert`, idField: 'opId', body: () => ({ items }), text: () => `Items made from ${lot.lotNo}: ${pcs} pieces, ${grams(wt)}`, onSuccess: onDone });
  if (save.unsure) return <UnsureWindow title={`Add items from ${lot.lotNo}`} u={save.unsure} onClose={onClose} />;
  return (
    <Modal title={`Add items from ${lot.lotNo}`} onClose={onClose}>
      <p className="text-sm text-muted">Left in this lot: <b>{lot.remainingPieces}</b> pieces, <b>{grams(lot.remainingNetMg)}</b>. Each item you add here is taken out of it and put into stock at this branch.</p>
      {rows.map(r => (
        <div key={r.key} className="space-y-2 rounded border border-line p-3 text-sm">
          <div className="flex items-center justify-between"><div className="flex gap-3">{(['existing', 'new'] as const).map(m => <label key={m} className="flex items-center gap-1"><input type="radio" checked={r.mode === m} onChange={() => upd(r.key, { mode: m })} />{m === 'existing' ? 'Existing item' : 'New item'}</label>)}</div>
            {rows.length > 1 && <button aria-label="Remove" className="text-muted hover:text-danger" onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))}>✕</button>}</div>
          {r.mode === 'existing'
            ? (r.product ? <div className="flex justify-between rounded bg-canvas p-2"><span><b>{r.product.name}</b><span className="block text-xs text-muted">{r.product.sku} · {grams(r.product.netMg)} each</span></span><button className="text-xs underline" onClick={() => upd(r.key, { product: undefined })}>Change</button></div> : <ProductPicker onPick={p => upd(r.key, { product: p })} />)
            : <div className="grid grid-cols-2 gap-3">
                <Field label="Name"><Input value={r.name} onChange={e => upd(r.key, { name: e.target.value })} /></Field>
                <Field label="For whom"><select className={inputCls} value={r.group || (groups.length === 1 ? groups[0] : '')} onChange={e => upd(r.key, { group: e.target.value, sub: '' })}><option value="">Choose…</option>{groups.map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select></Field>
                <Field label="Sub-category (optional)"><select className={inputCls} value={r.sub} onChange={e => upd(r.key, { sub: e.target.value })}><option value="">None</option>{subsFor(r).map(s => <option key={s._id} value={s._id}>{s.name}</option>)}</select></Field>
                <Field label="Gross weight each (g)"><Input inputMode="decimal" value={r.gross} onChange={e => upd(r.key, { gross: e.target.value })} /></Field>
                <Field label="Net weight each (g)" hint="blank = same as gross"><Input inputMode="decimal" value={r.net} onChange={e => upd(r.key, { net: e.target.value })} /></Field>
                <Field label="Making charge"><select className={inputCls} value={r.mType} onChange={e => upd(r.key, { mType: e.target.value })}><option value="PER_GRAM">₹ per gram</option><option value="FLAT">Fixed ₹</option><option value="PERCENT">% of metal</option></select></Field>
                <Field label="Making value" hint="blank = the standard making charge"><Input inputMode="decimal" value={r.mValue} onChange={e => upd(r.key, { mValue: e.target.value })} /></Field></div>}
          <Field label="Pieces"><Input inputMode="numeric" value={r.pieces} onChange={e => upd(r.key, { pieces: e.target.value.replace(/\D/g, '') })} /></Field>
          {r.mode === 'existing' && r.product && mismatch(r.product) && <p className="text-danger">This item is not the same metal, purity and category as the lot.</p>}
        </div>))}
      <div className="flex gap-3 text-sm"><button className="underline" onClick={() => setRows(rs => [...rs, blank('existing')])}>+ Another existing item</button><button className="underline" onClick={() => setRows(rs => [...rs, blank('new')])}>+ Another new item</button></div>
      <div className={`rounded border p-3 text-sm ${over ? 'border-danger text-danger' : 'border-line'}`}>Taking <b>{pcs}</b> pieces, <b>{grams(wt)}</b> → left after: <b>{lot.remainingPieces - pcs}</b> pieces, <b>{grams(lot.remainingNetMg - wt)}</b>{over && ' — more than the lot has'}</div>
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={over || !rows.every(rowOk)} onClick={() => save.mutate()}>Add to stock</Button>
    </Modal>);
}
