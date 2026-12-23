import type { Paper } from '@ajay/shared';
import { PAPERS } from '@ajay/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { formatINR } from '@/lib/format';
import { useActiveBranch, useDebounced } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Money } from '@/components/ui/Money';
import { PAPER_TEXT } from '@/components/ui/PrintPdf';
import { PayModeOptions } from '@/components/ui/PayMode';
import { LocalScheme, addLocalInstalment, localSchemeList } from '@/offline/local';
import { DairySlip, printDairySlip } from '@/offline/receipt';
import { enqueue, nextProvisionalNo } from '@/offline/sync';

/** Dairy savings without internet: find a scheme in the copy on this device and take an instalment. It is sent when the connection is back. */
export function OfflineDairy() {
  const branch = useActiveBranch(), [q, setQ] = useState(''), dq = useDebounced(q), [open, setOpen] = useState<LocalScheme | null>(null), qc = useQueryClient();
  const list = useQuery({ queryKey: ['local-dairy', dq, branch?._id], networkMode: 'always', staleTime: 0, enabled: !!branch, queryFn: () => localSchemeList(dq, branch!._id) });
  const items = list.data ?? [];
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="font-display text-2xl">Dairy savings</h1>
      <p className="mt-2 rounded border border-warn bg-gold-wash p-3 text-sm text-warn" role="status">Working offline: this list is the copy on this device. Instalments are saved here and sent when the internet is back; the official receipt number is given then.</p>
      <Input className="mt-4 max-w-xs" placeholder="Scheme number, customer or mobile" aria-label="Search schemes" value={q} onChange={e => setQ(e.target.value)} />
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-paper text-sm">{items.map(s => (
        <li key={s._id} className="flex items-center justify-between gap-3 p-3"><div><div className="font-medium">{s.schemeNo} · {s.customer}</div><div className="text-xs text-muted">{s.mobile} · {formatINR(s.monthlyPaise, { decimals: false })} a month · {s.paidMonths} of {s.durationMonths} paid · balance <Money paise={s.balancePaise} /></div></div>
          {s.left > 0 ? <Button onClick={() => setOpen(s)}>Collect</Button> : <span className="text-xs text-muted">fully paid</span>}</li>))}
        {list.data && items.length === 0 && <li className="p-6 text-center text-muted">{dq ? 'No scheme found on this device.' : 'No schemes on this device yet. Connect to the internet once.'}</li>}</ul>
      {open && branch && <CollectOffline scheme={open} branch={branch} onClose={() => { setOpen(null); void qc.invalidateQueries({ queryKey: ['local-dairy'] }); }} />}
    </div>);
}

function CollectOffline({ scheme: s, branch, onClose }: { scheme: LocalScheme; branch: { _id: string; name: string; address?: string; receiptPaper?: Paper }; onClose: () => void }) {
  const [n, setN] = useState(1), [mode, setMode] = useState('CASH'), [ref, setRef] = useState(''), [slip, setSlip] = useState<DairySlip | null>(null), [error, setError] = useState(''), [paper, setPaper] = useState<Paper>(branch.receiptPaper ?? 'A5');
  const saving = useRef(false), [busy, setBusy] = useState(false), amount = n * s.monthlyPaise;
  const save = async () => {
    if (saving.current) return;                             // two quick presses are one instalment
    saving.current = true; setBusy(true); setError('');
    try {
      const provisionalNo = await nextProvisionalNo(), at = new Date();
      await enqueue('DAIRY_PAYMENT', { schemeId: s._id, branchId: s.branchId, amountPaise: amount, mode, ...(ref.trim() && { ref: ref.trim() }), offlineAt: at.toISOString(), provisionalNo },
        { label: `Dairy instalment ${s.schemeNo} · ${s.customer}`, amountPaise: amount, provisionalNo });
      setSlip({ branchName: branch.name, branchAddress: branch.address, provisionalNo, at, customer: { name: s.customer, mobile: s.mobile }, schemeNo: s.schemeNo, instalments: n, paidMonths: s.paidMonths + n, durationMonths: s.durationMonths, mode, amountPaise: amount });
      await addLocalInstalment(s._id, amount).catch(() => undefined);      // the next download corrects it anyway
    } catch (e) { saving.current = false; setError(`Could not save on this device: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  if (slip) return (
    <Modal title="Saved on this device" onClose={onClose}>
      <p className="text-sm">Slip <b>{slip.provisionalNo}</b> · {formatINR(slip.amountPaise)}. It is sent when the internet is back.</p>
      <div className="flex gap-2"><Button variant="primary" className="flex-1" onClick={() => printDairySlip(slip, paper)}>Print slip</Button>
        <select aria-label="Paper size" value={paper} onChange={e => setPaper(e.target.value as Paper)} className="rounded border border-line bg-paper px-2 text-sm text-ink">{PAPERS.map(p => <option key={p} value={p}>{PAPER_TEXT[p]}</option>)}</select><Button onClick={onClose}>Done</Button></div>
    </Modal>);
  return (
    <Modal title={`Collect: ${s.schemeNo}`} onClose={onClose}>
      <p className="text-sm text-muted">{s.customer} · {s.paidMonths} of {s.durationMonths} paid on this device's copy</p>
      <Field label="How many instalments?"><select className={inputCls} value={n} onChange={e => setN(Number(e.target.value))}>{Array.from({ length: s.left }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} × {formatINR(s.monthlyPaise, { decimals: false })}</option>)}</select></Field>
      <div className="text-lg font-semibold">{formatINR(amount)}</div>
      <Field label="Paid by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field>
      <Field label="Reference (optional)"><Input maxLength={60} value={ref} onChange={e => setRef(e.target.value)} /></Field>
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button variant="primary" className="w-full" busy={busy} onClick={() => void save()}>Save instalment on this device</Button>
    </Modal>);
}
