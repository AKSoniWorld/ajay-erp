import { hasPermission, ratesNotSetToday } from '@ajay/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateIST } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { useRates } from './useRates';

/** Asks once a minute, so the reminder also comes on a screen that stays open over midnight. */
export function useOldRates(grades?: string[]) {
  const { data } = useRates(), [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  return ratesNotSetToday(data as any, now, grades).map(o => ({ ...o, branch: data?.[o.key]?.SALE?.source === 'BRANCH' }));
}

/** "Today's rate is not set yet." It only reminds; bills can still be made. `grades`: only these, such as the ones on a bill. */
export function RateNotice({ grades, className = '' }: { grades?: string[]; className?: string }) {
  const old = useOldRates(grades), role = useAuth(s => s.user!.role), branchId = useAuth(s => s.activeBranchId), qc = useQueryClient();
  const own = old.filter(o => o.branch), head = old.filter(o => !o.branch);
  const canHead = head.length > 0 && hasPermission(role, 'rate.set'), canOwn = own.length > 0 && !!branchId && hasPermission(role, 'rate.branch.set');
  const same = useMutation({
    mutationFn: async () => { if (canHead) await api('/rates/same-today', { body: {} }); if (canOwn) await api(`/rates/branch/${branchId}/same-today`, { body: {} }); },
    onSettled: () => { qc.invalidateQueries({ queryKey: ['rates'] }); qc.invalidateQueries({ queryKey: ['rate-history'] }); },
  });
  if (!old.length) return null;
  const days = [...new Set(old.map(o => o.day))];
  return (
    <div className={`rounded border border-warn bg-gold-wash p-3 text-sm text-warn ${className}`} role="status">
      <b>Today's rate is not set.</b> {days.length === 1 ? `${old.map(o => o.label).join(', ')}: from ${dateIST(days[0])}.` : `${old.map(o => `${o.label} from ${dateIST(o.day)}`).join(', ')}.`}
      {canHead || canOwn ? (
        <div className="mt-2 flex flex-wrap items-center gap-3"><Link to="/rates" className="underline">Set today's rate</Link><Button type="button" busy={same.isPending} onClick={() => same.mutate()}>The rate is the same today</Button></div>
      ) : <span> {role === 'STAFF' ? 'Ask the owner before you make a bill.' : 'The admin sets it.'}</span>}
      {same.error && <p className="mt-2 text-danger" role="alert">{(same.error as Error).message}</p>}
    </div>);
}
