import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateIST, formatINR, grams, rupeesToPaise, todayIST } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { UnsureEntry } from '@/components/ui/UnsureEntry';
import { num } from '@/features/pos/types';
import { lotLabel } from '@/features/stock/BulkStock';
import { VendorField } from '@/features/suppliers/VendorField';
import { TransferDialog, useBranchNames } from '@/features/transfers/TransfersPage';
import { useSaveOnce } from '@/offline/saveOnce';
import { ProductPicker } from './ProductPicker';

const STATE: Record<string, [string, string]> = { WAITING: ['waiting for confirmation', 'text-warn'], CONFIRMED: ['confirmed', 'text-ok'], REJECTED: ['not confirmed', 'text-danger'], NOTED: ['only noted', 'text-muted'] };
/** Where the pieces of an item that was typed on a bill came from, in a few words. */
export function SourceText({ p, name }: { p: any; name: (id: any) => string }) {
  const o = p.origin;
  if (!o) return <span className="text-warn">Not entered</span>;
  if (o.kind === 'VENDOR') return <>Vendor: {p.vendor?.name ?? '—'}{o.purchaseNo && <span className="text-muted"> · {o.purchaseNo}</span>}</>;
  if (o.kind === 'ORDER') return <>Made by {o.karigar ?? 'a karigar'} for order <Link className="underline" to={`/orders?open=${o.orderId}`}>{o.orderNo}</Link></>;
  if (o.kind === 'BULK') return <>Combined stock {o.lotNo}</>;
  return <>From {name(o.branchId)}{STATE[o.state] && <span className={STATE[o.state][1]}> · {STATE[o.state][0]}</span>}</>;
}

type Kind = 'VENDOR' | 'BRANCH' | 'BULK';
/**
 * Only for an item that was typed on a bill: it came into the books from nowhere. The owner says where the pieces came from,
 * and the vendor's account, the other branch's stock or the combined stock is corrected with it.
 */
export function ItemSource({ product, onChanged }: { product: any; onChanged: () => void }) {
  const user = useAuth(s => s.user!), qc = useQueryClient(), names = useBranchNames(), id = product._id;
  const q = useQuery({ queryKey: ['item-source', id], queryFn: () => api<any>(`/products/${id}/source`), retry: false });
  const [editing, setEditing] = useState(false), [kind, setKind] = useState<Kind>('VENDOR'), [supplierId, setSupplier] = useState(''), [withCost, setWithCost] = useState(false);
  const [cost, setCost] = useState(''), [fine, setFine] = useState(false), [billNo, setBillNo] = useState(''), [billDate, setBillDate] = useState(todayIST());
  const [fromBranchId, setFrom] = useState(''), [theirs, setTheirs] = useState<any>(null), [lotId, setLot] = useState(''), [openTransfer, setOpen] = useState('');
  const sale = q.data?.sale, o = q.data?.origin, n: number = sale?.qty ?? 1, pieces = `${n} piece${n === 1 ? '' : 's'}`, vendor = supplierId || q.data?.vendor?._id || '';
  const lots = useQuery({ queryKey: ['bulk-stock', 'for-item', sale?.branchId, product.metal, product.karat], enabled: kind === 'BULK' && !!sale && product.metal !== 'DIAMOND',
    queryFn: () => api<any>('/bulk-stock', { query: { branchId: sale.branchId, status: 'OPEN', metal: product.metal, karat: product.metal === 'GOLD' ? product.karat : undefined, limit: 100 } }) });
  const fits = (lots.data?.items ?? []).filter((l: any) => product.metal === 'GOLD' || Math.abs(l.purityPct - product.purityPct) <= 0.01), lot = fits.find((l: any) => l._id === lotId);
  const short = lot && (lot.remainingPieces < n || lot.remainingNetMg < n * product.netMg);

  const refresh = () => { for (const k of ['item-source', 'bulk-stock', 'bulk-lot', 'stock', 'stock-summary', 'transfers', 'suppliers', 'supplier', 'purchases']) qc.invalidateQueries({ queryKey: [k] }); onChanged(); };
  const done = () => { setEditing(false); setSupplier(''); setWithCost(false); setCost(''); setBillNo(''); setFrom(''); setTheirs(null); setLot(''); refresh(); };
  const save = useSaveOnce({ path: `/products/${id}/source`, text: () => `Source of ${product.name} (${product.sku})`, onSuccess: done,
    body: () => kind === 'VENDOR' ? { kind, supplierId: vendor, ...(withCost && { purchase: { unitCostPaise: rupeesToPaise(num(cost)), ...(fine && { settleInFine: true }), ...(billNo.trim() && { billNo: billNo.trim() }), billDate: `${billDate}T00:00:00+05:30` } }) }
      : kind === 'BRANCH' ? { kind, fromBranchId, ...(theirs && { productId: theirs._id }) } : { kind, lotId } });
  const clear = useSaveOnce({ path: `/products/${id}/source`, key: `/products/${id}/source-off`, body: () => ({ kind: 'NONE' }), text: () => `Source of ${product.name} (${product.sku}) taken off`, onSuccess: done });

  const box = 'mt-4 rounded-lg border border-line bg-paper p-4 text-sm', title = <h2 className="font-medium">Where did {n === 1 ? 'this piece' : 'these pieces'} come from?</h2>;
  if (q.isError) return <section className={box}><h2 className="font-medium">Where did it come from?</h2><p className="mt-1 text-muted">{(q.error as Error).message}</p></section>;
  if (!sale) return null;
  const unsure = save.unsure ?? clear.unsure;
  if (unsure) return <section className={box}>{title}<div className="mt-3"><UnsureEntry u={unsure} /></div></section>;
  const ready = kind === 'VENDOR' ? !!vendor && (!withCost || (cost !== '' && num(cost) >= 0 && !!billDate)) : kind === 'BRANCH' ? !!fromBranchId : !!lot && !short;
  const others = names.all.filter(b => b._id !== sale.branchId), mine = (b: string) => user.role === 'ADMIN' || user.branchIds.includes(b);
  return (
    <section className={box}>
      {title}
      <p className="mt-1 text-muted">Typed on {sale.invoiceNumber ? <>bill <Link className="underline" to={`/invoices/${sale.invoiceId}`}>{sale.invoiceNumber}</Link></> : 'a bill'} and sold at {names.name(sale.branchId)}: {pieces}, {grams(product.netMg)}{n > 1 ? ' each' : ''}{sale.at && ` · ${dateIST(sale.at)}`}.</p>

      {o && !editing && (
        <div className="mt-3 space-y-2">
          <p><SourceText p={{ origin: o, vendor: q.data.vendor }} name={names.name} />{o.kind === 'BRANCH' && o.sku && <span className="text-muted"> · their item {o.sku}</span>}</p>
          {o.kind !== 'VENDOR' && q.data.vendor && <p className="text-muted">Vendor: {q.data.vendor.name}</p>}
          {o.kind === 'BRANCH' && o.state === 'WAITING' && <p className="text-muted">The stock of {names.name(o.branchId)} goes down by {pieces} when its owner confirms {o.transferNo}.</p>}
          {o.kind === 'BRANCH' && o.state === 'REJECTED' && <p className="text-danger">{names.name(o.branchId)} says it was not its piece{o.note ? `: ${o.note}` : ''}. Choose another source.</p>}
          {o.kind === 'ORDER' ? <p className="text-muted">Its metal left the karigar’s account when it was finished, so there is nothing more to enter.</p> : <div className="flex flex-wrap gap-2">
            {o.transferId && <Button type="button" onClick={() => setOpen(String(o.transferId))}>{o.state === 'WAITING' && mine(String(o.branchId)) ? 'Confirm now' : `Open ${o.transferNo}`}</Button>}
            <Button type="button" onClick={() => { setKind(o.kind); setEditing(true); }}>Change</Button>
            <Button type="button" variant="ghost" busy={clear.isPending} onClick={() => { if (window.confirm('Take this answer off? What it corrected is put back.')) clear.mutate(); }}>Take off</Button></div>}
        </div>)}

      {(!o || editing) && (
        <div className="mt-3 space-y-4">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Source">
            {([['VENDOR', 'Vendor'], ['BRANCH', 'Another branch'], ['BULK', 'Combined stock']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`rounded border px-3 py-2 ${kind === k ? 'border-gold bg-gold-wash font-medium text-gold-deep' : 'border-line'}`}>{l}</button>)}</div>

          {kind === 'VENDOR' && <>
            <VendorField label="Vendor" none="Choose…" value={vendor} onChange={setSupplier} />
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={withCost} onChange={e => setWithCost(e.target.checked)} /><span>Enter the purchase too<span className="block text-xs text-muted">It goes on the vendor’s account as what we owe. No stock is added, because {n === 1 ? 'the piece is' : 'the pieces are'} sold already.</span></span></label>
            {withCost && <div className="grid gap-3 sm:grid-cols-2">
              <Field label={fine ? 'Making per piece (₹)' : 'Cost per piece (₹)'} hint={n > 1 && cost ? `${n} × = ${formatINR(rupeesToPaise(num(cost)) * n)}` : undefined}><Input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} /></Field>
              <Field label="Bill date"><Input type="date" value={billDate} onChange={e => setBillDate(e.target.value)} /></Field>
              <Field label="Vendor’s bill number (optional)"><Input value={billNo} onChange={e => setBillNo(e.target.value)} /></Field>
              {product.metal !== 'DIAMOND' && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={fine} onChange={e => setFine(e.target.checked)} /><span>Pay for the metal in fine weight<span className="block text-xs text-muted">{grams(Math.round(n * product.netMg * product.purityPct / 100))} fine {product.metal === 'GOLD' ? 'gold' : 'silver'} is owed; only the making is cash.</span></span></label>}
            </div>}</>}

          {kind === 'BRANCH' && <>
            <Field label="Came from branch"><select className={inputCls} value={fromBranchId} onChange={e => { setFrom(e.target.value); setTheirs(null); }}><option value="">Choose…</option>{others.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></Field>
            {fromBranchId && (theirs
              ? <p className="flex items-center justify-between gap-3 rounded border border-line p-2"><span><b>{theirs.name}</b> <span className="text-muted">{theirs.sku} · {grams(theirs.netMg)}</span></span><button type="button" className="underline" onClick={() => setTheirs(null)}>Change</button></p>
              : <div><div className="mb-1 font-medium">Which item is it in {names.name(fromBranchId)}’s stock?</div><ProductPicker branchId={mine(fromBranchId) ? fromBranchId : undefined} onPick={setTheirs} /></div>)}
            {fromBranchId && <p className="text-muted">{theirs ? `The owner of ${names.name(fromBranchId)} gets a request on the Transfers page. When he confirms, ${pieces} of ${theirs.sku} leave${n === 1 ? 's' : ''} that branch’s stock.` : 'Without choosing the item, only the branch is noted and no stock changes.'}</p>}</>}

          {kind === 'BULK' && <>
            {fits.length > 0 && <Field label="Taken from"><select className={inputCls} value={lotId} onChange={e => setLot(e.target.value)}><option value="">Choose…</option>{fits.map((l: any) => <option key={l._id} value={l._id}>{l.lotNo} · {lotLabel(l)}{l.description ? ` · ${l.description}` : ''} · {l.remainingPieces} pcs, {grams(l.remainingNetMg)} left</option>)}</select></Field>}
            {(lots.data || product.metal === 'DIAMOND') && !fits.length && <p className="text-muted">{names.name(sale.branchId)} has no open combined stock of the same metal and purity.</p>}
            {lot && <p className={short ? 'text-danger' : 'text-muted'}>{short ? `${lot.lotNo} has only ${lot.remainingPieces} piece(s), ${grams(lot.remainingNetMg)} left; this needs ${pieces}, ${grams(n * product.netMg)}.` : `${pieces} and ${grams(n * product.netMg)} are taken out of ${lot.lotNo}. ${lot.remainingPieces - n} piece(s), ${grams(lot.remainingNetMg - n * product.netMg)} stay.`}</p>}</>}

          {save.error && <p className="text-danger" role="alert">{save.error.message}</p>}
          <div className="flex gap-2"><Button type="button" variant="primary" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()}>Save the source</Button>{editing && <Button type="button" onClick={() => setEditing(false)}>Back</Button>}</div>
        </div>)}
      {clear.error && <p className="mt-2 text-danger" role="alert">{clear.error.message}</p>}
      {openTransfer && <TransferDialog id={openTransfer} onClose={() => setOpen('')} onChanged={refresh} />}
    </section>);
}
