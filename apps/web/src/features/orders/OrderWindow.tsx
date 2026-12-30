import { ORDER_STATUS_LABEL, OrderStatus, hasPermission, orderReadyMessage, payModeLabel } from '@ajay/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateIST, dateTimeIST, formatINR, grams, rupeesToPaise, todayIST } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PayModeOptions, refHint } from '@/components/ui/PayMode';
import { PhotoPick } from '@/components/ui/PhotoPick';
import { PrintButton } from '@/components/ui/PrintPdf';
import { SendPdf } from '@/components/ui/SendPdf';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { JobDialog } from '@/features/karigar/KarigarPage';
import { WhatsAppDialog } from '@/features/messages/WhatsAppDialog';
import { gToMg, num } from '@/features/pos/types';
import { useSaveOnce } from '@/offline/saveOnce';
import { OrderForm, useKarigars } from './OrderForm';
import { Delivery, Pictures, itemLine } from './bits';

const STEPS: OrderStatus[] = ['NEW', 'WITH_KARIGAR', 'READY', 'BILLED'];
const Row = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="flex justify-between gap-4 border-b border-line py-2 last:border-0"><dt className="text-muted">{k}</dt><dd className="text-right">{children}</dd></div>;
type Act = 'edit' | 'assign' | 'ready' | 'rework' | 'advance' | 'cancel' | 'job' | 'tell';

/** One order: what was ordered, where it is, and the next step as the big button. */
export function OrderWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const role = useAuth(s => s.user!.role), nav = useNavigate(), qc = useQueryClient(), [act, setAct] = useState<Act | null>(null);
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<any>(`/orders/${id}`) }), o = q.data;
  const refresh = () => { setAct(null); for (const k of ['order', 'orders', 'reminders', 'karigars', 'karigar', 'karigar-job', 'karigar-jobs', 'karigar-stock', 'cust-account', 'daybook', 'bulk-stock', 'stock-summary']) qc.invalidateQueries({ queryKey: [k] }); };
  if (!o) return <Modal title="Custom order" onClose={onClose}><p className={`text-sm ${q.error ? 'text-danger' : 'text-muted'}`}>{q.error ? (q.error as Error).message : 'Opening…'}</p></Modal>;
  const status = o.status as OrderStatus, open = STEPS.indexOf(status) >= 0 && status !== 'BILLED', canKarigar = hasPermission(role, 'karigar.manage'), making = status === 'NEW' || status === 'WITH_KARIGAR';
  const canReady = status === 'NEW' || canKarigar, left = o.estimatePaise ? Math.max(0, o.estimatePaise - o.advancePaise) : 0, short = open && o.customerAdvancePaise < o.advancePaise;
  return (
    <Modal title={o.item.name} onClose={onClose}>
      <p className="text-sm text-muted">{o.orderNo}, {dateIST(o.createdAt)}</p>
      {status === 'CANCELLED' ? <p className="rounded border border-line bg-canvas px-3 py-2 text-sm"><b>Cancelled.</b> {o.cancelReason}{o.lotNo && ` (the piece is in combined stock ${o.lotNo})`}</p>
        : <ol className="flex gap-1 text-center text-xs" aria-label="Where the order is">{STEPS.map((s, i) => <li key={s} aria-current={s === status ? 'step' : undefined} className={`flex-1 rounded px-1 py-1.5 ${s === status ? 'bg-gold font-semibold text-[#17130a]' : i < STEPS.indexOf(status) ? 'bg-gold-wash text-gold-deep' : 'bg-canvas text-muted'}`}>{ORDER_STATUS_LABEL[s]}</li>)}</ol>}

      {/* the next step */}
      {status === 'NEW' && canKarigar && <Button variant="primary" className="w-full" onClick={() => setAct('assign')}>Give to a karigar</Button>}
      {status === 'NEW' && !canKarigar && <p className="text-sm text-muted">The owner or admin gives this order to a karigar.</p>}
      {status === 'WITH_KARIGAR' && canReady && <Button variant="primary" className="w-full" onClick={() => setAct('ready')}>Ready: the piece is back</Button>}
      {status === 'WITH_KARIGAR' && !canReady && <p className="text-sm text-muted">{o.karigar} is working on it. The owner or admin enters it when the piece is back.</p>}
      {status === 'READY' && <Button variant="primary" className="w-full" onClick={() => nav(`/pos?order=${id}`)}>Make the bill</Button>}
      {status === 'BILLED' && <Button variant="primary" className="w-full" onClick={() => nav(`/invoices/${o.invoiceId}`)}>Open bill {o.invoiceNumber}</Button>}

      <dl className="text-sm">
        <Row k="Customer"><Link className="font-medium underline" to={`/customers/${o.customer._id}`}>{o.customer.name}</Link><br /><a className="text-muted" href={`tel:+91${o.customer.mobile}`}>{o.customer.mobile}</a></Row>
        <Row k="Item">{itemLine(o.item)}</Row>
        {o.done && <Row k="Finished weight">{grams(o.done.netMg)}{o.done.grossMg > o.done.netMg && <span className="text-muted"> (gross {grams(o.done.grossMg)})</span>}{o.done.note && <><br /><span className="text-muted">{o.done.note}</span></>}</Row>}
        <Row k="Delivery"><Delivery day={o.deliveryDate} status={status} /></Row>
        <Row k="Estimated cost">{o.estimatePaise ? formatINR(o.estimatePaise) : 'not entered'}</Row>
        <Row k="Advance">{o.advancePaise ? formatINR(o.advancePaise) : 'none'}{o.advances.map((a: any) => <span key={a.receiptNo} className="block text-xs text-muted">{a.receiptNo}, {payModeLabel(a.mode)}{o.advances.length > 1 && `, ${formatINR(a.amountPaise)}`}</span>)}</Row>
        {left > 0 && open && <Row k="Left to pay (estimate)">{formatINR(left)}</Row>}
        {o.karigar && <Row k="Karigar">{o.karigar}{o.job && <span className="block text-xs text-muted">{o.job.jobNo}{o.job.dueDate && making && `, to be brought by ${dateIST(`${o.job.dueDate}T00:00:00+05:30`)}`}</span>}</Row>}
        {o.remark && <Row k="Remark"><span className="whitespace-pre-wrap">{o.remark}</span></Row>}
      </dl>
      {short && <p className="text-sm text-warn">{o.customer.name} has only {formatINR(o.customerAdvancePaise)} left in the advance account. The rest was used on another bill or paid back.</p>}
      {(o.designs.length > 0 || o.done?.photo) && <div><div className="mb-1 text-sm font-medium">{o.done?.photo ? 'Finished piece and designs' : 'Designs'}</div><Pictures title="Design" photos={[...(o.done?.photo ? [o.done.photo] : []), ...o.designs]} /></div>}

      {/* everything else */}
      {status !== 'CANCELLED' && <div className="flex flex-wrap gap-2">
        {open && <Button onClick={() => setAct('advance')}>Add advance</Button>}
        {status === 'WITH_KARIGAR' && canKarigar && o.job && <Button onClick={() => setAct('job')}>Give metal</Button>}
        {status === 'NEW' && <Button onClick={() => setAct('ready')}>Ready without a karigar</Button>}
        {status === 'WITH_KARIGAR' && canKarigar && <Button onClick={() => setAct('assign')}>Change karigar</Button>}
        {status === 'READY' && <Button onClick={() => setAct('tell')}>Tell the customer on WhatsApp</Button>}
        {status === 'READY' && (canKarigar || !o.done.fromKarigar) && <Button onClick={() => setAct('rework')}>Needs a change</Button>}
        {status === 'READY' && canKarigar && o.job?.status === 'OPEN' && <Button onClick={() => setAct('job')}>Karigar’s job {o.job.jobNo}</Button>}
        {open && <Button onClick={() => setAct('edit')}>Change details</Button>}
        {open && hasPermission(role, 'invoice.void') && <Button variant="ghost" className="text-danger" onClick={() => setAct('cancel')}>Cancel the order</Button>}
      </div>}
      {status !== 'CANCELLED' && <div className="space-y-2 border-t border-line pt-4">
        <PrintButton path={`/orders/${id}/slip/pdf`} kind="receipt" label="Order slip for the customer" variant="ghost" />
        <div className="flex flex-wrap gap-2"><SendPdf path={`/orders/${id}/slip/pdf?size=A5`} filename={`${o.orderNo}.pdf`} mobile={o.customer.mobile} text={`Your order ${o.orderNo} at Ajay Jewellers: ${o.item.name}.`} />
          {canKarigar && making && o.karigar && <SendPdf path={`/orders/${id}/karigar-slip/pdf?size=A5`} filename={`${o.job?.jobNo ?? o.orderNo}.pdf`} mobile={o.job?.mobile} text={`${o.orderNo}: ${o.item.name}, ${itemLine(o.item)}.`} label="Send the work to the karigar" />}</div>
      </div>}
      <details className="text-sm"><summary className="cursor-pointer text-muted">What happened so far</summary><ul className="mt-2 space-y-1 text-muted">{o.history.map((h: any, i: number) => <li key={i}>{dateTimeIST(h.at)}: {h.text} ({h.name})</li>)}</ul></details>

      {act === 'edit' && <OrderForm order={o} onClose={() => setAct(null)} onSaved={refresh} />}
      {act === 'assign' && <Assign o={o} onClose={() => setAct(null)} onDone={refresh} />}
      {act === 'ready' && <Ready o={o} onClose={() => setAct(null)} onDone={refresh} />}
      {act === 'rework' && <Rework o={o} onClose={() => setAct(null)} onDone={refresh} />}
      {act === 'advance' && <Advance o={o} onClose={() => setAct(null)} onDone={refresh} />}
      {act === 'cancel' && <Cancel o={o} onClose={() => setAct(null)} onDone={refresh} />}
      {act === 'job' && <JobDialog id={o.job.jobId} onClose={refresh} onChanged={() => { for (const k of ['order', 'karigars', 'karigar-stock']) qc.invalidateQueries({ queryKey: [k] }); }} />}
      {act === 'tell' && <WhatsAppDialog customer={o.customer} initialText={orderReadyMessage({ name: o.customer.name, orderNo: o.orderNo, item: o.item.name })} onClose={() => setAct(null)} />}
    </Modal>);
}

interface Step { o: any; onClose: () => void; onDone: () => void }
const Err = ({ e }: { e: Error | null }) => (e ? <p className="text-sm text-danger" role="alert">{e.message}</p> : null);

function Assign({ o, onClose, onDone }: Step) {
  const ks = useKarigars(), [karigarId, setK] = useState(''), [due, setDue] = useState<string>(o.job?.dueDate ?? o.deliveryDate), list = (ks.data ?? []).filter((k: any) => k._id !== o.karigarId);
  const m = useSaveOnce({ path: `/orders/${o._id}/assign`, body: () => ({ karigarId, ...(due && { dueDate: due }) }), text: () => `${o.orderNo} given to a karigar`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Give to a karigar" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title={o.karigar ? 'Give to another karigar' : 'Give to a karigar'} onClose={onClose}>
      {ks.data && !list.length ? <p className="text-sm">There is no {o.karigar ? 'other ' : ''}karigar yet. Add one under <Link className="underline" to="/karigar">Karigars</Link>.</p>
        : <Field label="Karigar"><select className={inputCls} value={karigarId} onChange={e => setK(e.target.value)}><option value="">Choose…</option>{list.map((k: any) => <option key={k._id} value={k._id}>{k.name}</option>)}</select></Field>}
      <Field label="To be brought by"><Input type="date" min={todayIST()} value={due} onChange={e => setDue(e.target.value)} /></Field>
      <p className="text-sm text-muted">He gets a job for this order. Metal is given there with “Give metal”.</p>
      <Err e={m.error} />
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={!karigarId} onClick={() => m.mutate()}>Give the work</Button>
    </Modal>);
}

function Ready({ o, onClose, onDone }: Step) {
  const from = o.status === 'WITH_KARIGAR', [net, setNet] = useState(''), [gross, setGross] = useState(''), [labour, setLabour] = useState(''), [close, setClose] = useState(false), [photo, setPhoto] = useState<string[]>([]), [note, setNote] = useState('');
  const netMg = gToMg(net), grossMg = gToMg(gross), bad = grossMg > 0 && grossMg < netMg;
  const m = useSaveOnce({ path: `/orders/${o._id}/ready`, text: () => `${o.orderNo} is ready: ${grams(netMg)}`, onSuccess: onDone,
    body: () => ({ netMg, ...(grossMg > 0 && { grossMg }), ...(from && num(labour) > 0 && { labourPaise: rupeesToPaise(num(labour)) }), ...(from && close && { closeJob: true }), ...(photo[0] && { photo: photo[0] }), ...(note.trim() && { note: note.trim() }) }) });
  if (m.unsure) return <UnsureWindow title="The piece is ready" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="The piece is ready" onClose={onClose}>
      <p className="text-sm text-muted">{itemLine(o.item)}{o.item.pieces > 1 && '. Enter the weight of all pieces together.'}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Net weight (g)"><Input autoFocus inputMode="decimal" value={net} onChange={e => setNet(e.target.value)} /></Field>
        <Field label="Gross weight (g)" error={bad ? 'Less than the net weight' : undefined}><Input inputMode="decimal" value={gross} onChange={e => setGross(e.target.value)} placeholder="same as net" /></Field></div>
      {from && <>
        <Field label={`Labour for ${o.karigar} (₹)`} hint="It is added to what we owe him"><Input inputMode="decimal" value={labour} onChange={e => setLabour(e.target.value)} placeholder="0" /></Field>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={close} onChange={e => setClose(e.target.checked)} /><span>All left-over metal is back<span className="block text-xs text-muted">His job {o.job?.jobNo} is closed. Metal that is missing then counts as wastage.</span></span></label></>}
      <div><div className="mb-1 text-sm font-medium">Photo of the piece (optional)</div><PhotoPick photos={photo} onChange={setPhoto} max={1} /></div>
      <Field label="Note (optional)"><Input value={note} maxLength={200} onChange={e => setNote(e.target.value)} /></Field>
      <Err e={m.error} />
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={netMg < 1 || bad} onClick={() => m.mutate()}>Save: ready</Button>
    </Modal>);
}

function Rework({ o, onClose, onDone }: Step) {
  const [note, setNote] = useState(''), m = useSaveOnce({ path: `/orders/${o._id}/rework`, body: () => ({ ...(note.trim() && { note: note.trim() }) }), text: () => `${o.orderNo} needs a change`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Needs a change" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Needs a change" onClose={onClose}>
      <p className="text-sm text-muted">{o.done.fromKarigar ? `The piece goes back to ${o.karigar}. Its weight (${grams(o.done.netMg)}) and labour are taken back, and you enter them again when it is ready.` : 'The order is open again. Enter the weight again when it is ready.'} Use this too when the weight was typed wrongly.</p>
      <Field label="What has to be changed (optional)"><Input autoFocus value={note} maxLength={200} onChange={e => setNote(e.target.value)} /></Field>
      <Err e={m.error} />
      <Button variant="primary" className="w-full" busy={m.isPending} onClick={() => m.mutate()}>{o.done.fromKarigar ? 'Back to the karigar' : 'Open again'}</Button>
    </Modal>);
}

function Advance({ o, onClose, onDone }: Step) {
  const [amount, setAmount] = useState(''), [mode, setMode] = useState('CASH'), [ref, setRef] = useState(''), paise = rupeesToPaise(num(amount));
  const m = useSaveOnce({ path: `/orders/${o._id}/advance`, body: () => ({ amountPaise: paise, mode, ...(ref.trim() && { ref: ref.trim() }) }), text: () => `Advance for ${o.orderNo}: ${formatINR(paise)} (${mode})`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Add advance" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Add advance" onClose={onClose}>
      <div className="grid grid-cols-2 gap-3"><Field label="Amount (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
        <Field label="Paid by"><select className={inputCls} value={mode} onChange={e => setMode(e.target.value)}><PayModeOptions /></select></Field></div>
      {mode !== 'CASH' && <Field label={`${refHint(mode)} (optional)`}><Input value={ref} maxLength={60} onChange={e => setRef(e.target.value)} /></Field>}
      <Err e={m.error} />
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={paise < 1} onClick={() => m.mutate()}>Save advance</Button>
    </Modal>);
}

function Cancel({ o, onClose, onDone }: Step) {
  const finished = o.status === 'READY', cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories'), staleTime: 5 * 60_000, enabled: finished }), [reason, setReason] = useState(''), [cat, setCat] = useState('');
  const m = useSaveOnce({ path: `/orders/${o._id}/cancel`, body: () => ({ reason: reason.trim(), ...(cat && { categoryId: cat }) }), text: () => `${o.orderNo} cancelled`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Cancel the order" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Cancel the order" onClose={onClose}>
      {o.advancePaise > 0 && <p className="text-sm">The advance of {formatINR(o.advancePaise)} stays in the account of {o.customer.name}. It can be used on another bill, or paid back on the customer’s page.</p>}
      {o.status === 'WITH_KARIGAR' && (o.job?.openFineMg > 0 ? <p className="text-sm">{o.karigar} still has metal for this order. His job {o.job.jobNo} stays open until you enter there what comes back.</p> : <p className="text-sm text-muted">The job of {o.karigar} is closed too.</p>)}
      {finished && <Field label={`The finished piece goes into combined stock${o.done.fromKarigar ? '' : ' (optional)'}`}><select className={inputCls} value={cat} onChange={e => setCat(e.target.value)}><option value="">{o.done.fromKarigar ? 'Choose the category…' : 'No, do not add it'}</option>{cats.data?.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>}
      <Field label="Reason"><Input autoFocus value={reason} maxLength={200} onChange={e => setReason(e.target.value)} /></Field>
      <Err e={m.error} />
      <Button variant="danger" className="w-full" busy={m.isPending} disabled={reason.trim().length < 3 || (finished && o.done.fromKarigar && !cat)} onClick={() => m.mutate()}>Cancel the order</Button>
    </Modal>);
}
