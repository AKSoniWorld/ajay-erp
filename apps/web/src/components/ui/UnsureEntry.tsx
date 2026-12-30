import { useMutation } from '@tanstack/react-query';
import { dateTimeIST } from '@/lib/format';
import { Unsure, forgetEntry, refusedEntry, savedText, sendEntry } from '@/offline/saveOnce';
import { Button } from './Button';
import { Modal } from './Modal';

const numberOf = (r: any) => r?.voucherNo ?? r?.entry?.voucherNo ?? r?.receiptNo ?? r?.entitlementNo ?? r?.loanNo ?? r?.lotNo ?? r?.orderNo ?? r?.jobNo ?? r?.transferNo ?? r?.schemeNo ?? r?.number;

/** An earlier entry without a clear answer: check it (it is saved if it was not, and never twice) or drop it. */
export function UnsureEntry({ u }: { u: Unsure }) {
  const { entry: e } = u, check = useMutation({ networkMode: 'always', mutationFn: () => sendEntry(u.key, e) });
  const drop = async () => { if (window.confirm('Remove this entry from the device? Look first whether it is already in the list: removing it here does not delete it there.')) { await forgetEntry(u.key); u.settle(); } };
  if (check.data !== undefined) return (
    <div className="space-y-3 text-sm" role="status"><p><b>{e.text}</b></p><p>{savedText(check.data)}{numberOf(check.data) && <> Number <b>{numberOf(check.data)}</b></>}</p><Button variant="primary" onClick={() => u.settle(check.data)}>Done</Button></div>);
  if (refusedEntry(check.error)) return (
    <div className="space-y-3 text-sm"><p><b>{e.text}</b></p><p className="text-danger" role="alert">It was not saved: {(check.error as Error).message}</p><Button variant="primary" onClick={() => u.settle()}>OK</Button></div>);
  return (
    <div className="space-y-3 text-sm">
      <p><b>{e.text}</b></p>
      <p className="text-warn" role="status">Entered on {dateTimeIST(new Date(e.at))}, but the connection was lost before the server answered, so it may already be saved. Press “Check and save”: it will not be recorded twice.</p>
      {check.error && !check.isPending && <p className="text-danger" role="alert">{(check.error as Error).message}</p>}
      <div className="flex flex-wrap gap-2"><Button variant="primary" busy={check.isPending} onClick={() => check.mutate()}>Check and save</Button><Button disabled={check.isPending} onClick={() => void drop()}>Remove</Button></div>
    </div>);
}

/** The same, in place of the form of a window. */
export const UnsureWindow = ({ title, u, onClose }: { title: string; u: Unsure; onClose: () => void }) => <Modal title={title} onClose={onClose}><UnsureEntry u={u} /></Modal>;
