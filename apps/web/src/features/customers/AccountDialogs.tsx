import { useEffect, useState } from 'react';
import { formatINR, rupeesToPaise } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { PrintButton } from '@/components/ui/PrintPdf';
import { PayModeOptions, UpiQr, refHint } from '@/components/ui/PayMode';
import { num } from '@/features/pos/types';
import { savedText, usePayOnce } from '@/offline/payOnce';
import { useSaveOnce } from '@/offline/saveOnce';

const ModeSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <select aria-label="Payment mode" className={inputCls} value={value} onChange={e => onChange(e.target.value)}><PayModeOptions /></select>);

/** Money received from the customer: an advance, or a payment against what they owe (kind = 'advance' | 'dues/payments'). Gives a numbered receipt. */
export function ReceiveDialog({ customerId, kind, due, onClose, onDone }: { customerId: string; kind: 'advance' | 'dues/payments'; due?: number; onClose: () => void; onDone: () => void }) {
  const branch = useActiveBranch(), [amount, setAmount] = useState(kind === 'dues/payments' && due ? (due / 100).toFixed(2) : ''), [mode, setMode] = useState('CASH'), [ref, setRef] = useState('');
  const p = usePayOnce(`/customers/${customerId}/${kind}`, kind === 'advance' ? 'Advance received' : 'Payment of dues', onDone);
  useEffect(() => { if (p.unsure) { setAmount((p.unsure.amountPaise / 100).toFixed(2)); setMode(p.unsure.mode); setRef(p.unsure.ref ?? ''); } }, [p.unsure]);
  const title = kind === 'advance' ? 'Receive an advance' : 'Collect payment of dues';
  if (p.data) return (
    <Modal title="Receipt" onClose={onClose}>
      <p className="text-sm">{savedText(p.data)} Receipt <b>{p.data.receiptNo}</b></p>
      <div className="flex gap-2"><PrintButton kind="receipt" label="Print receipt" path={`/customers/${customerId}/receipts/${p.data.receiptNo}/pdf`} /><Button onClick={onClose}>Done</Button></div>
    </Modal>);
  return (
    <Modal title={title} onClose={onClose}>
      {p.notice && <p className="text-sm text-warn" role="status">{p.notice}</p>}
      {kind === 'dues/payments' && due !== undefined && <p className="text-sm text-muted">Outstanding: {formatINR(due)}</p>}
      <Field label="Amount (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
      <Field label="Paid by"><ModeSelect value={mode} onChange={setMode} /></Field>
      <Field label="Reference (optional)" hint={refHint(mode)}><Input maxLength={60} value={ref} onChange={e => setRef(e.target.value)} /></Field>
      {mode === 'UPI' && <UpiQr upi={branch?.upi} amountPaise={rupeesToPaise(num(amount))} note={kind === 'advance' ? 'Advance' : 'Payment of dues'} />}
      {p.error && <p className="text-sm text-danger" role="alert">{p.error.message}</p>}
      <Button variant="primary" className="w-full" busy={p.busy} disabled={!branch || num(amount) <= 0} onClick={() => p.save({ branchId: branch!._id, amountPaise: rupeesToPaise(num(amount)), mode, ...(ref && { ref }) })}>Save and issue receipt</Button>
    </Modal>);
}

export function RefundDialog({ customerId, balance, onClose, onDone }: { customerId: string; balance: number; onClose: () => void; onDone: () => void }) {
  const branch = useActiveBranch(), [amount, setAmount] = useState((balance / 100).toFixed(2)), [mode, setMode] = useState('CASH'), [reason, setReason] = useState('');
  const p = usePayOnce(`/customers/${customerId}/advance/refund`, 'Advance refunded', r => { if (!r.savedEarlierAt) onDone(); });
  useEffect(() => { if (p.unsure) { setAmount((p.unsure.amountPaise / 100).toFixed(2)); setMode(p.unsure.mode); setReason(p.unsure.reason ?? ''); } }, [p.unsure]);
  if (p.data?.savedEarlierAt) return <Modal title="Refund the advance" onClose={onDone}><p className="text-sm">{savedText(p.data)}</p><Button onClick={onDone}>Done</Button></Modal>;
  return (
    <Modal title="Refund the advance" onClose={onClose}>
      <p className="text-sm text-muted">Unused advance: {formatINR(balance)}</p>
      {p.notice && <p className="text-sm text-warn" role="status">{p.notice}</p>}
      <Field label="Amount to refund (₹)"><Input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
      <Field label="Refunded by"><ModeSelect value={mode} onChange={setMode} /></Field>
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {p.error && <p className="text-sm text-danger" role="alert">{p.error.message}</p>}
      <Button variant="danger" className="w-full" busy={p.busy} disabled={!branch || num(amount) <= 0 || reason.trim().length < 3} onClick={() => p.save({ branchId: branch!._id, amountPaise: rupeesToPaise(num(amount)), mode, reason })}>Refund</Button>
    </Modal>);
}

/** Admin only: correct a balance or write off a due. Always recorded with the reason. */
export function AdjustDialog({ customerId, onClose, onDone }: { customerId: string; onClose: () => void; onDone: () => void }) {
  const [account, setAccount] = useState('DUE'), [type, setType] = useState('DECREASE'), [amount, setAmount] = useState(''), [reason, setReason] = useState('');
  const m = useSaveOnce({ path: `/customers/${customerId}/adjustments`, body: () => ({ account, type, amountPaise: rupeesToPaise(num(amount)), reason }), text: () => `Customer ${account === 'DUE' ? 'due' : 'advance'} ${type === 'INCREASE' ? 'raised' : 'lowered'} by ${formatINR(rupeesToPaise(num(amount)))}: ${reason}`, onSuccess: onDone });
  if (m.unsure) return <UnsureWindow title="Correct a balance" u={m.unsure} onClose={onClose} />;
  return (
    <Modal title="Correct a balance" onClose={onClose}>
      <Field label="Account"><select className={inputCls} value={account} onChange={e => setAccount(e.target.value)}><option value="DUE">Due (what they owe)</option><option value="ADVANCE">Advance (what we hold)</option></select></Field>
      <Field label="Change"><select className={inputCls} value={type} onChange={e => setType(e.target.value)}><option value="DECREASE">Reduce it{account === 'DUE' ? ' (write off)' : ''}</option><option value="INCREASE">Increase it</option></select></Field>
      <Field label="Amount (₹)"><Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
      <Field label="Reason"><Input value={reason} onChange={e => setReason(e.target.value)} /></Field>
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}
      <Button variant="primary" className="w-full" busy={m.isPending} disabled={num(amount) <= 0 || reason.trim().length < 3} onClick={() => m.mutate()}>Save correction</Button>
    </Modal>);
}
