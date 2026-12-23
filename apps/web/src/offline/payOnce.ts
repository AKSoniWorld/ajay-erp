import { payModeLabel } from '@ajay/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { dateTimeIST, formatINR } from '@/lib/format';
import { kvGet, newId } from './db';
import { Entry, UNSURE, newEntry, sendEntry } from './saveOnce';

export { savedText } from './saveOnce';
interface Payment { amountPaise: number; mode: string; ref?: string; reason?: string; branchId?: string }

/**
 * Saves money received from or paid back to a customer exactly once: an advance, a refund, a due payment, a dairy instalment.
 * Like useSaveOnce, but an entry that got no clear answer is put back into the form, so the amount can still be corrected.
 */
export function usePayOnce(path: string, what: string, onSuccess?: (saved: any) => void) {
  const key = UNSURE + path, [id, setId] = useState(newId), [unsure, setUnsure] = useState<Entry<Payment> | null>(null);
  useEffect(() => { kvGet<Entry<Payment>>(key).then(e => { if (e) { setId(e.requestId); setUnsure(e); } }).catch(() => undefined); }, [key]);
  const m = useMutation({
    networkMode: 'always',                                  // the default waits silently for a connection
    mutationFn: (body: Payment): Promise<any> => sendEntry(key, newEntry(id, path, body, `${what}: ${formatINR(body.amountPaise)} (${payModeLabel(body.mode)})`)),
    onSuccess,
  });
  const notice = unsure && !m.data ? `${formatINR(unsure.body.amountPaise)} (${payModeLabel(unsure.body.mode)}) on ${dateTimeIST(new Date(unsure.at))} got no clear answer from the server, so it may already be saved. Press the button to check: it will not be recorded twice.` : null;
  return { save: m.mutate, busy: m.isPending, error: m.error as Error | null, data: m.data, unsure: unsure?.body ?? null, notice };
}
