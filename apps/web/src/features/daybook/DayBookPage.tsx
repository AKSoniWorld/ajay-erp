import { hasPermission } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { downloadFile } from '@/lib/files';
import { formatINR, rupeesToPaise, todayIST } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { PayModeOptions } from '@/components/ui/PayMode';
import { num } from '@/features/pos/types';
import { useSaveOnce } from '@/offline/saveOnce';

const qs = (o: Record<string, string | undefined>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
const MODES = [['', 'All'], ['CASH', 'Cash'], ['UPI', 'UPI'], ['CARD', 'Card'], ['BANK', 'Bank / cheque']];

/** Day book (every money movement of a period) and the daily cash report with day close. */
export function DayBookPage() {
  const user = useAuth(s => s.user)!, active = useAuth(s => s.activeBranchId), { data: all } = useBranches();
  const mine = (all ?? []).filter(b => user.role === 'ADMIN' || user.branchIds.includes(b._id));
  const [tab, setTab] = useState<'book' | 'cash'>('cash'), [branchId, setBranch] = useState<string>(''), [from, setFrom] = useState(todayIST()), [to, setTo] = useState(todayIST()), [mode, setMode] = useState('');
  const bid = branchId || (mine.find(b => b._id === active)?._id ?? mine[0]?._id ?? '');
  const sel = `${inputCls} mt-1`;
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="font-display text-2xl">Day book & cash</h1>
      <p className="text-sm text-muted">Every rupee that came in or went out — bills, advances, dairy, supplier payments, loans, karigar and expenses — in one place.</p>
      <div role="tablist" className="mt-4 flex gap-1 border-b border-line">
        {([['cash', 'Daily cash report'], ['book', 'Day book']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-gold font-medium' : 'border-transparent text-muted'}`}>{l}</button>)}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3 text-sm text-muted">
        {mine.length > 1 && <label>Branch<select className={sel} value={bid} onChange={e => setBranch(e.target.value)}>{mine.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></label>}
        <label>{tab === 'cash' ? 'Day' : 'From'}<Input type="date" className="mt-1" value={from} onChange={e => { setFrom(e.target.value); if (tab === 'cash' || e.target.value > to) setTo(e.target.value); }} /></label>
        {tab === 'book' && <><label>To<Input type="date" className="mt-1" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
          <label>Mode<select className={sel} value={mode} onChange={e => setMode(e.target.value)}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label></>}
      </div>
      {tab === 'book' ? <Book branchId={bid} from={from} to={to} mode={mode} /> : bid ? <Cash branchId={bid} day={from} /> : null}
    </div>);
}

function Book({ branchId, from, to, mode }: { branchId: string; from: string; to: string; mode: string }) {
  const q = useQuery({ queryKey: ['daybook', branchId, from, to, mode], queryFn: () => api<any>(`/daybook?${qs({ branchId, from, to, mode })}`) });
  const r = q.data, path = (f: string) => `/daybook?${qs({ branchId, from, to, mode, format: f })}`;
  return (
    <div className="mt-4">
      {q.isError && <p className="text-sm text-danger" role="alert">{(q.error as Error).message}</p>}
      {r && <>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="space-x-4"><span>Money in <b className="num">{formatINR(r.totals.inPaise)}</b></span><span>Money out <b className="num">{formatINR(r.totals.outPaise)}</b></span><span>Net <b className="num">{formatINR(r.totals.netPaise)}</b></span></div>
          <div className="flex gap-2"><Button onClick={() => downloadFile(path('csv'), `day-book-${from}_${to}.csv`)}>CSV</Button><Button onClick={() => downloadFile(path('pdf'), `day-book-${from}_${to}.pdf`)}>PDF</Button></div>
        </div>
        <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Time</th><th className="p-3 font-medium">Voucher</th><th className="p-3 font-medium">Particulars</th><th className="p-3 font-medium">Party</th><th className="p-3 font-medium">Mode</th><th className="p-3 text-right font-medium">In</th><th className="p-3 text-right font-medium">Out</th></tr></thead>
          <tbody>{r.rows.map((x: any, i: number) => <tr key={i} className="border-b border-line last:border-0"><td className="p-3 whitespace-nowrap text-muted">{x.time}</td><td className="p-3">{x.voucherNo}</td><td className="p-3">{x.label}</td><td className="p-3">{x.party}</td><td className="p-3 text-xs">{x.mode}</td>
            <td className="p-3 text-right num">{x.inPaise ? formatINR(x.inPaise) : ''}</td><td className="p-3 text-right num">{x.outPaise ? formatINR(x.outPaise) : ''}</td></tr>)}
            {r.rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted">No money moved in this period.</td></tr>}</tbody></table></div>
      </>}
    </div>);
}

function Cash({ branchId, day }: { branchId: string; day: string }) {
  const role = useAuth(s => s.user!.role), qc = useQueryClient(), canClose = hasPermission(role, 'cash.close'), canEntry = hasPermission(role, 'cash.entry');
  const q = useQuery({ queryKey: ['cash-report', branchId, day], queryFn: () => api<any>(`/daybook/cash-report?${qs({ branchId, day })}`) });
  const entries = useQuery({ queryKey: ['cash-entries', branchId, day], enabled: canEntry, queryFn: () => api<any[]>(`/daybook/entries?${qs({ branchId, day })}`) });
  const [counted, setCounted] = useState(''), [note, setNote] = useState(''), [dlg, setDlg] = useState<null | 'entry' | 'opening'>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['cash-report'] }); qc.invalidateQueries({ queryKey: ['cash-entries'] }); qc.invalidateQueries({ queryKey: ['daybook'] }); setDlg(null); };
  const close = useMutation({ mutationFn: () => api('/daybook/close', { body: { branchId, day, countedPaise: rupeesToPaise(num(counted)), ...(note && { note }) } }), onSuccess: refresh });
  const voidE = useMutation({ mutationFn: (id: string) => api(`/daybook/entries/${id}/void`, { body: { reason: 'Entered by mistake' } }), onSuccess: refresh });
  const r = q.data, path = (f: string) => `/daybook/cash-report?${qs({ branchId, day, format: f })}`;
  if (!r) return <p className="mt-4 text-sm text-muted">{q.isError ? (q.error as Error).message : 'Loading…'}</p>;
  const diff = r.close?.variancePaise ?? 0, late = r.close?.changedPaise ?? 0, closed = !!r.close && role !== 'ADMIN';
  const List = ({ title, rows, total }: { title: string; rows: { label: string; amountPaise: number }[]; total: number }) => (
    <div className="rounded-lg border border-line bg-paper p-4"><div className="flex justify-between font-medium"><span>{title}</span><span className="num">{formatINR(total)}</span></div>
      <ul className="mt-2 space-y-1 text-sm">{rows.map(x => <li key={x.label} className="flex justify-between"><span className="text-muted">{x.label}</span><span className="num">{formatINR(x.amountPaise)}</span></li>)}{rows.length === 0 && <li className="text-muted">Nothing.</li>}</ul></div>);
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-muted">{r.branchName} · {day}{!r.openingSet && <span className="ml-2 text-warn">Opening cash not set — counted from the first entry</span>}</div>
        <div className="flex flex-wrap gap-2">{canClose && <Button onClick={() => setDlg('opening')}>Set opening cash</Button>}{canEntry && <Button disabled={closed} title={closed ? 'This day is closed. Enter it for today, or ask the admin.' : undefined} onClick={() => setDlg('entry')}>Add expense / cash entry</Button>}
          <Button onClick={() => downloadFile(path('pdf'), `cash-report-${day}.pdf`)}>PDF</Button></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Opening cash</div><div className="mt-1 text-xl font-semibold num">{formatINR(r.openingPaise)}</div></div>
        <div className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">Should be in the drawer</div><div className="mt-1 text-xl font-semibold num">{formatINR(r.expectedClosingPaise)}</div></div>
        <div className={`rounded-lg border bg-paper p-4 ${r.close && diff !== 0 ? 'border-warn' : 'border-line'}`}><div className="text-sm text-muted">Counted</div>
          {r.close ? <><div className="mt-1 text-xl font-semibold num">{formatINR(r.close.countedPaise)}</div><div className={`text-xs ${diff === 0 ? 'text-muted' : 'text-warn'}`}>{diff === 0 ? 'Matches' : `${diff > 0 ? 'Excess' : 'Short'} ${formatINR(Math.abs(diff))}`}</div></> : <div className="mt-1 text-sm text-muted">Not counted yet</div>}</div>
      </div>
      {late !== 0 && <p className="rounded border border-warn bg-gold-wash p-3 text-sm text-warn" role="status">Entries for this day came in after it was closed (for example a bill made offline that day). The cash that should be in the drawer changed by {formatINR(late)}. Count again and press “Update day close”.</p>}
      <div className="grid gap-3 md:grid-cols-2"><List title="Cash received" rows={r.cash.in} total={r.cash.inPaise} /><List title="Cash paid" rows={r.cash.out} total={r.cash.outPaise} /></div>
      <p className="text-sm text-muted">UPI received {formatINR(r.digital.upiInPaise)} · paid {formatINR(r.digital.upiOutPaise)} · Card received {formatINR(r.digital.cardInPaise)} · paid {formatINR(r.digital.cardOutPaise)} · Bank received {formatINR(r.digital.bankInPaise ?? 0)} · paid {formatINR(r.digital.bankOutPaise ?? 0)} (not part of the cash in the drawer)</p>
      {canClose && (
        <form className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-paper p-4" onSubmit={e => { e.preventDefault(); close.mutate(); }}>
          <Field label="Cash counted in the drawer (₹)"><Input inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value)} /></Field>
          <Field label="Note (optional)"><Input value={note} onChange={e => setNote(e.target.value)} /></Field>
          <Button type="submit" variant="primary" busy={close.isPending} disabled={counted.trim() === ''}>{r.close ? 'Update day close' : 'Close the day'}</Button>
          {close.error && <p className="w-full text-sm text-danger" role="alert">{(close.error as Error).message}</p>}
        </form>)}
      {canEntry && (entries.data?.length ?? 0) > 0 && (
        <div><h3 className="text-sm font-medium">Expenses and cash entries on this day</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-paper text-sm">{entries.data!.map((e: any) => (
            <li key={e._id} className="flex items-center justify-between gap-3 p-3"><span className={e.status === 'VOID' ? 'text-muted line-through' : ''}>{e.voucherNo} · {e.kind === 'EXPENSE' ? 'Expense' : e.kind === 'OTHER_IN' ? 'Cash in' : 'Cash out'}{e.category ? ` — ${e.category}` : ''}{e.narration ? ` (${e.narration})` : ''} · {e.mode}</span>
              <span className="flex items-center gap-3"><span className="num">{formatINR(e.amountPaise)}</span>{e.status === 'ACTIVE' && <button className="text-xs underline" onClick={() => voidE.mutate(e._id)}>Void</button>}</span></li>))}</ul></div>)}
      {dlg === 'entry' && <EntryDialog branchId={branchId} day={day} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === 'opening' && <OpeningDialog branchId={branchId} day={day} onClose={() => setDlg(null)} onDone={refresh} />}
    </div>);
}

function EntryDialog({ branchId, day, onClose, onDone }: { branchId: string; day: string; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState('EXPENSE'), [mode, setMode] = useState('CASH'), [amount, setAmount] = useState(''), [category, setCategory] = useState(''), [narration, setNarration] = useState('');
  const m = useSaveOnce({ path: '/daybook/entries', body: () => ({ branchId, day, kind, mode, amountPaise: rupeesToPaise(num(amount)), ...(category && { category }), ...(narration && { narration }) }),
    text: () => `${kind === 'EXPENSE' ? 'Shop expense' : kind === 'OTHER_IN' ? 'Cash put in' : 'Cash taken out'} for ${day}: ${formatINR(rupeesToPaise(num(amount)))} (${mode})${category ? `, ${category}` : ''}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Expense or cash entry" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Expense or cash entry" onClose={onClose}>
      <Field label="What"><select className={inputCls} value={kind} onChange={e => setKind(e.target.value)}><option value="EXPENSE">Shop expense</option><option value="OTHER_IN">Cash put in</option><option value="OTHER_OUT">Cash taken out</option></select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
        <Field label="Paid by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field></div>
      <Field label="Category" hint="e.g. Tea, Rent, Salary"><Input value={category} onChange={e => setCategory(e.target.value)} /></Field>
      <Field label="Note (optional)"><Input value={narration} onChange={e => setNarration(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={num(amount) < 1} onClick={() => m.mutate()}>Save entry for {day}</Button>
    </Modal>);
}
function OpeningDialog({ branchId, day, onClose, onDone }: { branchId: string; day: string; onClose: () => void; onDone: () => void }) {
  const cur = useQuery({ queryKey: ['cash-opening', branchId], queryFn: () => api<any>(`/daybook/opening?branchId=${branchId}`) });
  const [date, setDate] = useState(day), [amount, setAmount] = useState('');
  const m = useMutation({ mutationFn: () => api('/daybook/opening', { method: 'PUT', body: { branchId, date, amountPaise: rupeesToPaise(num(amount)) } }), onSuccess: onDone });
  return (
    <Modal title="Opening cash" onClose={onClose}>
      <p className="text-sm text-muted">Cash in the drawer at the START of the chosen day. Every cash report counts forward from here.{cur.data && ` Now: ${formatINR(cur.data.amountPaise)} from ${cur.data.date}.`}</p>
      <div className="grid grid-cols-2 gap-3"><Field label="Starting on"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field><Field label="Cash (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field></div>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={amount.trim() === ''} onClick={() => m.mutate()}>Save opening cash</Button>
    </Modal>);
}
