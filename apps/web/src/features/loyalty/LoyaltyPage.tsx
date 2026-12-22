import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { num } from '@/features/pos/types';

/** Admin: how loyalty points are earned and what they are worth. */
export function LoyaltyPage() {
  const qc = useQueryClient(), q = useQuery({ queryKey: ['loyalty-rules'], queryFn: () => api<any>('/loyalty/rules') });
  const [f, setF] = useState({ enabled: true, earn: '', rupeesPerPoint: '', min: '', maxPct: '' });
  useEffect(() => { if (q.data) setF({ enabled: q.data.enabled, earn: String(q.data.earnPointsPer100), rupeesPerPoint: String(q.data.redeemPaisePerPoint / 100), min: String(q.data.minRedeemPoints), maxPct: String(q.data.maxRedeemPct) }); }, [q.data]);
  const save = useMutation({ mutationFn: () => api('/loyalty/rules', { method: 'PUT', body: { enabled: f.enabled, earnPointsPer100: num(f.earn), redeemPaisePerPoint: Math.round(num(f.rupeesPerPoint) * 100), minRedeemPoints: Math.round(num(f.min)), maxRedeemPct: Math.round(num(f.maxPct)) } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['loyalty-rules'] }) });
  const earn = num(f.earn), worth = num(f.rupeesPerPoint);
  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="font-display text-2xl">Loyalty points</h1>
      <p className="text-sm text-muted">Customers earn points on every bill and can use them on a later bill. Points reduce the amount to pay after tax, so GST and making charges are not affected.</p>
      <div className="mt-5 space-y-4 rounded-lg border border-line bg-paper p-5">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={e => setF(x => ({ ...x, enabled: e.target.checked }))} />Loyalty points are on</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Points earned per ₹100" hint="on the bill's taxable value (before GST)"><Input inputMode="decimal" value={f.earn} onChange={e => setF(x => ({ ...x, earn: e.target.value }))} /></Field>
          <Field label="Value of one point (₹)"><Input inputMode="decimal" value={f.rupeesPerPoint} onChange={e => setF(x => ({ ...x, rupeesPerPoint: e.target.value }))} /></Field>
          <Field label="Least points to use at a time"><Input inputMode="numeric" value={f.min} onChange={e => setF(x => ({ ...x, min: e.target.value.replace(/\D/g, '') }))} /></Field>
          <Field label="Most of a bill points may pay (%)"><Input inputMode="numeric" value={f.maxPct} onChange={e => setF(x => ({ ...x, maxPct: e.target.value.replace(/\D/g, '') }))} /></Field>
        </div>
        {earn > 0 && worth > 0 && <p className="text-sm text-muted">So a ₹1,00,000 bill earns {Math.floor(1000 * earn)} points, worth {formatINR(Math.floor(1000 * earn) * worth * 100)} ({((1000 * earn * worth) / 1000).toFixed(2)}% back).</p>}
        {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
        <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>Save</Button>{save.isSuccess && <span className="ml-3 text-sm text-muted">Saved.</span>}
      </div>
    </div>);
}
