import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTimeIST, formatINR, grams, rupeesToPaise, todayIST } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { MobileField, mobileOk } from '@/components/ui/MobileField';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { PayModeOptions } from '@/components/ui/PayMode';
import { num } from '@/features/pos/types';
import { mgOf } from '@/features/suppliers/bits';
import { useSaveOnce } from '@/offline/saveOnce';

const KIND: Record<string, string> = { ISSUE: 'Metal given', RECEIPT: 'Goods received', RETURN: 'Metal returned', PAYMENT: 'Labour paid' };
const Bal = ({ label, value, good }: { label: string; value: string; good?: string }) => <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">{label}</div><div className="mt-1 text-xl font-semibold num">{value}</div>{good && <div className="text-xs text-muted">{good}</div>}</div>;

/** Karigars (goldsmiths): metal given, finished goods back, wastage, labour. */
export function KarigarPage() {
  const [tab, setTab] = useState<'karigars' | 'stock'>('karigars');
  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex gap-1 border-b border-line" role="tablist">{([['karigars', 'Karigars and jobs'], ['stock', 'Karigar stock (metal held)']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-gold font-medium' : 'border-transparent text-muted'}`}>{l}</button>)}</div>
      {tab === 'karigars' ? <Karigars /> : <KarigarStockView />}
    </div>);
}

/** The metal that is with karigars — its own stock, kept apart from the shop's stock and raw metal. */
function KarigarStockView() {
  const q = useQuery({ queryKey: ['karigar-stock'], queryFn: () => api<any>('/karigar-stock') });
  const r = q.data;
  return (
    <div className="mt-4">
      <p className="text-sm text-muted">Metal given to karigars that has not yet come back as finished goods or returned. It is not part of the shop's stock until the goods are received.</p>
      {r && <div className="mt-3 grid gap-3 sm:grid-cols-2">{(['GOLD', 'SILVER'] as const).map(m => <div key={m} className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">{m === 'GOLD' ? 'Gold' : 'Silver'} with karigars</div><div className="mt-1 text-xl font-semibold num">{grams(r.totals[m].fineMg)} fine</div><div className="text-xs text-muted">{grams(r.totals[m].netMg)} as given</div></div>)}</div>}
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Karigar</th><th className="p-3 font-medium">Metal</th><th className="p-3 text-right font-medium">Purity</th><th className="p-3 text-right font-medium">Weight</th><th className="p-3 text-right font-medium">Fine weight</th></tr></thead>
        <tbody>{(r?.items ?? []).map((h: any) => <tr key={`${h.karigarId}${h.branchId}${h.metal}${h.purityPct}`} className="border-b border-line last:border-0"><td className="p-3 font-medium">{h.karigar}</td><td className="p-3">{h.metal === 'GOLD' ? 'Gold' : 'Silver'}</td><td className="p-3 text-right num">{h.purityPct}%</td><td className="p-3 text-right num">{grams(h.netMg)}</td><td className="p-3 text-right num font-semibold">{grams(h.fineMg)}</td></tr>)}
          {r && r.items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No metal is with any karigar.</td></tr>}</tbody></table></div>
    </div>);
}

function Karigars() {
  const [q, setQ] = useState(''), [adding, setAdding] = useState(false), [openId, setOpenId] = useState('');
  const list = useQuery({ queryKey: ['karigars', q], queryFn: () => api<any>('/karigars', { query: { q: q || undefined, limit: 100 } }) });
  return (
    <div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl">Karigars</h1><p className="text-sm text-muted">Give metal for a job, receive the finished jewellery, see the wastage, pay the labour.</p></div><Button variant="primary" onClick={() => setAdding(true)}>Add karigar</Button></div>
      <Input className="mt-4 max-w-xs" placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)} />
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Karigar</th><th className="p-3 text-right font-medium">Gold held (fine)</th><th className="p-3 text-right font-medium">Silver held (fine)</th><th className="p-3 text-right font-medium">Labour owed</th></tr></thead>
        <tbody>{(list.data?.items ?? []).map((k: any) => <tr key={k._id} className="cursor-pointer border-b border-line last:border-0 hover:bg-gold-wash" onClick={() => setOpenId(k._id)}>
          <td className="p-3 font-medium">{k.name}{!k.active && <span className="ml-2 text-xs text-muted">inactive</span>}<div className="text-xs font-normal text-muted">{k.mobile}</div></td><td className="p-3 text-right num">{grams(k.fineGoldMg)}</td><td className="p-3 text-right num">{grams(k.fineSilverMg)}</td><td className="p-3 text-right num">{formatINR(k.cashPaise)}</td></tr>)}
          {list.data && list.data.items.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted">No karigars yet.</td></tr>}</tbody></table></div>
      {adding && <AddKarigar onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.refetch(); }} />}
      {openId && <KarigarDetail id={openId} onClose={() => setOpenId('')} onChanged={() => list.refetch()} />}
    </div>);
}

function AddKarigar({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(''), [mobile, setMobile] = useState(''), [address, setAddress] = useState('');
  const m = useMutation({ mutationFn: () => api('/karigars', { body: { name: name.trim(), ...(mobile && { mobile }), ...(address && { address }) } }), onSuccess: onDone });
  return (
    <Modal title="Add karigar" onClose={onClose}>
      <Field label="Name"><Input autoFocus value={name} onChange={e => setName(e.target.value)} /></Field><MobileField label="Mobile (optional)" optional value={mobile} onChange={setMobile} /><Field label="Address (optional)"><Input value={address} onChange={e => setAddress(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={name.trim().length < 2 || !mobileOk(mobile, true)} onClick={() => m.mutate()}>Save</Button>
    </Modal>);
}

function KarigarDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const branch = useActiveBranch(), qc = useQueryClient();
  const k = useQuery({ queryKey: ['karigar', id], queryFn: () => api<any>(`/karigars/${id}`) });
  const jobs = useQuery({ queryKey: ['karigar-jobs', id], queryFn: () => api<any>('/karigar-jobs', { query: { karigarId: id, limit: 50 } }) });
  const [dlg, setDlg] = useState<null | 'job' | 'pay'>(null), [jobId, setJobId] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['karigar', id] }); qc.invalidateQueries({ queryKey: ['karigar-jobs'] }); qc.invalidateQueries({ queryKey: ['daybook'] }); onChanged(); setDlg(null); };
  const d = k.data;
  if (!d) return <Modal title="Karigar" onClose={onClose}><p className="text-sm text-muted">Opening…</p></Modal>;
  return (
    <Modal title={d.name} onClose={onClose}>
      <div className="grid grid-cols-3 gap-3"><Bal label="Gold held (fine)" value={grams(d.fineGoldMg)} good="our metal with them" /><Bal label="Silver held (fine)" value={grams(d.fineSilverMg)} /><Bal label="Labour owed" value={formatINR(d.cashPaise)} good={d.cashPaise < 0 ? 'paid in advance' : undefined} /></div>
      {(d.holdings?.length ?? 0) > 0 && <div className="rounded border border-line p-3 text-sm"><div className="font-medium">Metal held (by purity)</div><ul className="mt-1 space-y-1 text-muted">{d.holdings.map((h: any) => <li key={`${h.branchId}${h.metal}${h.purityPct}`} className="flex justify-between"><span>{h.metal === 'GOLD' ? 'Gold' : 'Silver'} {h.purityPct}%</span><span className="num">{grams(h.netMg)} · {grams(h.fineMg)} fine</span></li>)}</ul></div>}
      <div className="flex gap-2"><Button variant="primary" onClick={() => setDlg('job')}>New job</Button><Button onClick={() => setDlg('pay')}>Pay labour</Button></div>
      <h3 className="text-sm font-medium">Jobs</h3>
      <ul className="divide-y divide-line rounded border border-line text-sm">{(jobs.data?.items ?? []).map((j: any) => (
        <li key={j._id} className="flex cursor-pointer items-center justify-between gap-3 p-3 hover:bg-gold-wash" onClick={() => setJobId(j._id)}><span><b>{j.jobNo}</b> · {j.description}{j.dueDate && <span className="text-xs text-muted"> · due {j.dueDate}</span>}</span>
          <span className="text-xs">{j.status === 'OPEN' ? 'Open' : 'Closed'}</span></li>))}{jobs.data?.items.length === 0 && <li className="p-4 text-center text-muted">No jobs yet.</li>}</ul>
      <h3 className="text-sm font-medium">Recent entries</h3>
      <div className="max-h-56 overflow-auto rounded border border-line"><table className="w-full text-sm"><tbody>{d.ledger.map((e: any) => <tr key={e._id} className="border-b border-line last:border-0 align-top"><td className="p-2 text-xs text-muted whitespace-nowrap">{dateTimeIST(e.at)}</td>
        <td className="p-2">{KIND[e.kind]}{e.jobNo && <span className="text-xs text-muted"> · {e.jobNo}</span>}{e.lotNo && <div className="text-xs text-muted">→ combined stock {e.lotNo}</div>}</td>
        <td className="p-2 text-right num">{e.netMg ? grams(e.netMg) : ''}{e.cashPaise ? <div className="text-xs">{formatINR(e.cashPaise)}</div> : null}</td></tr>)}</tbody></table></div>
      {dlg === 'job' && <NewJob karigarId={id} branchId={branch?._id} onClose={() => setDlg(null)} onDone={(j: any) => { refresh(); setJobId(j._id); }} />}
      {dlg === 'pay' && <PayLabour karigarId={id} branchId={branch?._id} owed={d.cashPaise} onClose={() => setDlg(null)} onDone={refresh} />}
      {jobId && <JobDialog id={jobId} onClose={() => setJobId('')} onChanged={refresh} />}
    </Modal>);
}

function NewJob({ karigarId, branchId, onClose, onDone }: { karigarId: string; branchId?: string; onClose: () => void; onDone: (j: any) => void }) {
  const [description, setD] = useState(''), [due, setDue] = useState('');
  const m = useSaveOnce({ path: '/karigar-jobs', key: `/karigar-jobs:${karigarId}`, body: () => ({ karigarId, branchId, description: description.trim(), ...(due && { dueDate: due }) }), text: () => `Karigar job: ${description.trim()}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="New job" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="New job" onClose={onClose}>
      <Field label="What is being made"><Input autoFocus value={description} onChange={e => setD(e.target.value)} placeholder="e.g. 10 plain chains, 22K" /></Field><Field label="Due date (optional)"><Input type="date" min={todayIST()} value={due} onChange={e => setDue(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!branchId || description.trim().length < 2} onClick={() => m.mutate()}>Create job</Button>
    </Modal>);
}
function PayLabour({ karigarId, branchId, owed, onClose, onDone }: { karigarId: string; branchId?: string; owed: number; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(''), [mode, setMode] = useState('CASH');
  const m = useSaveOnce({ path: `/karigars/${karigarId}/pay`, body: () => ({ branchId, amountPaise: rupeesToPaise(num(amount)), mode }), text: () => `Labour paid to a karigar: ${formatINR(rupeesToPaise(num(amount)))} (${mode})`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Pay labour" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Pay labour" onClose={onClose}>
      <p className="text-sm text-muted">Owed now: {formatINR(owed)}. Paying more is recorded as an advance.</p>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount ₹"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field><Field label="By"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field></div>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!branchId || num(amount) < 1} onClick={() => m.mutate()}>Save payment</Button>
    </Modal>);
}

/** One job: metal given and back, labour, wastage. A custom order opens its job here too; its piece is received there, with “Ready”. */
export function JobDialog({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const qc = useQueryClient(), q = useQuery({ queryKey: ['karigar-job', id], queryFn: () => api<any>(`/karigar-jobs/${id}`) });
  const [act, setAct] = useState<null | 'issue' | 'receive' | 'return'>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['karigar-job', id] }); onChanged(); setAct(null); };
  const close = useMutation({ mutationFn: () => api(`/karigar-jobs/${id}/close`, { body: {} }), onSuccess: refresh });
  const j = q.data;
  if (!j) return <Modal title="Job" onClose={onClose}><p className="text-sm text-muted">Opening…</p></Modal>;
  const row = (label: string, m: any) => m.lostFineMg !== undefined && (m.lostFineMg !== 0 || m.pct !== 0) ? <div>{label}: {grams(m.lostFineMg)} fine lost ({m.pct}%)</div> : null;
  return (
    <Modal title={`${j.jobNo} — ${j.karigar?.name}`} onClose={onClose}>
      {j.orderId && <p className="rounded bg-gold-wash px-3 py-2 text-sm">For the custom order <Link className="font-medium underline" to={`/orders?open=${j.orderId}`} onClick={onClose}>{j.orderNo}</Link>. {j.pieceBack ? 'Its piece is back.' : 'When the piece is back, press “Ready” there.'}</p>}
      <p className="text-sm text-muted">{j.description} · {j.status === 'OPEN' ? 'Open' : `Closed ${j.closedAt ? dateTimeIST(j.closedAt) : ''}`}</p>
      {(['GOLD', 'SILVER'] as const).map(m => (j[m].issuedFineMg || j[m].receivedFineMg || j[m].returnedFineMg) ? <div key={m} className="rounded border border-line p-3 text-sm"><div className="font-medium">{m === 'GOLD' ? 'Gold' : 'Silver'} (fine weight)</div>
        <div className="mt-1 text-muted">Given {grams(j[m].issuedFineMg)} · Goods back {grams(j[m].receivedFineMg)} · Returned {grams(j[m].returnedFineMg)}</div><div className="mt-1 font-medium">{row(j.status === 'OPEN' ? 'Not accounted for yet' : 'Wastage', j.summary[m])}</div></div> : null)}
      <p className="text-sm">Labour charged so far: <b className="num">{formatINR(j.labourPaise)}</b></p>
      {j.status === 'OPEN' && <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => setAct('issue')}>Give metal</Button>{(!j.orderId || j.pieceBack) && <Button onClick={() => setAct('receive')}>Receive goods</Button>}<Button onClick={() => setAct('return')}>Metal returned</Button>{(!j.orderId || j.pieceBack) && <Button variant="ghost" busy={close.isPending} onClick={() => close.mutate()}>Close the job</Button>}</div>}
      {close.error && <p className="text-sm text-danger" role="alert">{(close.error as Error).message}</p>}
      <ul className="space-y-1 text-sm text-muted">{j.ledger.map((e: any) => <li key={e._id}>{dateTimeIST(e.at)} · {KIND[e.kind]} {e.netMg ? `${grams(e.netMg)} ${e.metal === 'GOLD' ? '' : 'silver '}${e.purityPct ? `(${e.purityPct}%)` : ''}` : ''}{e.cashPaise ? ` · labour ${formatINR(e.cashPaise)}` : ''}</li>)}</ul>
      {act && <Move kind={act} jobId={id} onClose={() => setAct(null)} onDone={refresh} />}
    </Modal>);
}

/** Give metal / receive goods / metal returned — one form with the fields each needs. */
function Move({ kind, jobId, onClose, onDone }: { kind: 'issue' | 'receive' | 'return'; jobId: string; onClose: () => void; onDone: () => void }) {
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000, enabled: kind === 'receive' });
  const [metal, setMetal] = useState('GOLD'), [karat, setKarat] = useState('22'), [purity, setPurity] = useState('92.5'), [net, setNet] = useState(''), [raw, setRaw] = useState(false), [labour, setLabour] = useState(''), [cat, setCat] = useState(''), [pieces, setPieces] = useState(''), [note, setNote] = useState('');
  const body = () => ({ metal, ...(metal === 'GOLD' ? { karat: Number(karat) } : { purityPct: num(purity) }), netMg: mgOf(net), ...(note && { note }),
    ...(kind === 'issue' && { fromRawStock: raw }), ...(kind === 'return' && { toRawStock: raw }), ...(kind === 'receive' && { ...(labour && { labourPaise: rupeesToPaise(num(labour)) }), categoryId: cat, pieces: Math.round(num(pieces)) }) });
  const title = { issue: 'Give metal to the karigar', receive: 'Receive finished goods', return: 'Metal returned by the karigar' }[kind];
  const m = useSaveOnce({ path: `/karigar-jobs/${jobId}/${kind}`, body, text: () => `${title}: ${grams(mgOf(net))} ${metal.toLowerCase()}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title={title} u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={title} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3"><Field label="Metal"><select className={inputCls} value={metal} onChange={e => setMetal(e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
        {metal === 'GOLD' ? <Field label="Purity"><select className={inputCls} value={karat} onChange={e => setKarat(e.target.value)}><option value="22">22K</option><option value="18">18K</option><option value="24">24K</option></select></Field> : <Field label="Purity %"><Input inputMode="decimal" value={purity} onChange={e => setPurity(e.target.value)} /></Field>}</div>
      <Field label={kind === 'receive' ? 'Weight of the goods (g)' : 'Weight (g)'}><Input autoFocus inputMode="decimal" value={net} onChange={e => setNet(e.target.value)} /></Field>
      {kind !== 'receive' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={raw} onChange={e => setRaw(e.target.checked)} />{kind === 'issue' ? 'Take it out of our raw (old) metal stock' : 'Put it back into our raw metal stock'}</label>}
      {kind === 'receive' && <>
        <Field label="Labour charge ₹ (optional)"><Input inputMode="decimal" value={labour} onChange={e => setLabour(e.target.value)} /></Field>
        <p className="text-sm text-muted">The goods leave the karigar's stock and enter this branch's stock as combined stock, ready to be made into items.</p>
        <div className="grid grid-cols-2 gap-3"><Field label="Category"><select className={inputCls} value={cat} onChange={e => setCat(e.target.value)}><option value="">Choose…</option>{cats.data?.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field><Field label="Pieces"><Input inputMode="numeric" value={pieces} onChange={e => setPieces(e.target.value.replace(/\D/g, ''))} /></Field></div></>}
      <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={mgOf(net) < 1 || (metal === 'SILVER' && num(purity) <= 0) || (kind === 'receive' && (!cat || num(pieces) < 1))} onClick={() => m.mutate()}>Save</Button>
    </Modal>);
}
