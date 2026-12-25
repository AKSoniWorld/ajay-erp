import { hasPermission } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTimeIST, formatINR, rupeesToPaise } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { RateNotice } from './RateNotice';
import { GRADES, KIND_LABEL, RateKind, useRates, type Grade } from './useRates';

const gradeLabel = (metal: string, karat?: number) => (metal === 'GOLD' ? `Gold ${karat}K` : 'Silver');

export function RatesPage() {
  const user = useAuth(s => s.user)!, canSet = hasPermission(user.role, 'rate.set');
  const { data, isLoading } = useRates(null);                 // head-office rates: what every branch uses unless it has its own
  const [edit, setEdit] = useState<{ g: Grade; kind: RateKind } | null>(null);
  return (
    <div className="mx-auto max-w-4xl p-6">
      <h1 className="font-display text-2xl">Rates</h1>
      <p className="mt-1 text-sm text-muted">
        Per gram. Selling rates price new bills, the old-metal rate values exchanged gold and silver, and the supplier rate converts cash to fine weight.
      </p>

      <RateNotice className="mt-4" />

      <h2 className="mt-6 font-medium">Head-office rates <span className="text-xs font-normal text-muted">(used by every branch that has no rate of its own)</span></h2>
      <p className="text-sm text-muted">{canSet ? 'Click a rate to change it. The new rate reaches all branches without their own rate.' : 'Only the admin can change head-office rates.'}</p>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted">
            <th className="p-3 font-medium">Grade</th>
            {(['SALE', 'EXCHANGE', 'MARKET'] as RateKind[]).map(k => <th key={k} className="p-3 text-right font-medium">{KIND_LABEL[k]}</th>)}
          </tr></thead>
          <tbody>{GRADES.map(g => (
            <tr key={g.key} className="border-b border-line last:border-0">
              <td className="p-3 font-medium">{g.label}</td>
              {(['SALE', 'EXCHANGE', 'MARKET'] as RateKind[]).map(k => {
                if (!g.kinds.includes(k)) return <td key={k} className="p-3 text-right text-muted">—</td>;
                const c = data?.[g.key]?.[k];
                const active = edit?.g.key === g.key && edit.kind === k;
                return (
                  <td key={k} className="p-2 text-right">
                    <button disabled={!canSet} onClick={() => setEdit({ g, kind: k })}
                      className={`rounded px-2 py-1 text-right enabled:hover:bg-gold-wash ${active ? 'bg-gold-wash ring-1 ring-gold' : ''}`}>
                      <div className={`num font-semibold ${c ? '' : 'text-muted'}`}>{isLoading ? '…' : c ? formatINR(c.ratePerGramPaise) : 'not set'}</div>
                      {c && <div className="text-xs text-muted">{dateTimeIST(c.at)}</div>}
                    </button>
                  </td>
                );
              })}
            </tr>))}
          </tbody>
        </table>
      </div>
      {edit && canSet && <RateEditor key={`${edit.g.key}${edit.kind}`} g={edit.g} kind={edit.kind} onDone={() => setEdit(null)} />}

      <BranchRates />
    </div>
  );
}

/** One branch's own selling rates: shows what it uses now, lets the branch owner (or admin) override or go back to head office. */
function BranchRates() {
  const user = useAuth(s => s.user)!, active = useAuth(s => s.activeBranchId), canBranch = hasPermission(user.role, 'rate.branch.set');
  const { data: all } = useBranches();
  const mine = (all ?? []).filter(b => user.role === 'ADMIN' || user.branchIds.includes(b._id));
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = picked ?? (mine.find(b => b._id === active)?._id ?? mine[0]?._id ?? null);
  const branch = mine.find(b => b._id === branchId);
  const { data, isLoading } = useRates(branchId);
  const [edit, setEdit] = useState<Grade | null>(null);
  const qc = useQueryClient();
  const revert = useMutation({
    mutationFn: (g: Grade) => api(`/rates/branch/${branchId}/clear`, { body: { metal: g.metal, ...(g.karat && { karat: g.karat }) } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rates'] }),
  });
  if (!branchId || !branch) return null;
  const sale = GRADES.filter(g => g.kinds.includes('SALE'));
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-medium">Branch selling rates</h2>
          <p className="text-sm text-muted">
            {canBranch ? 'A branch can set its own selling rate. It changes only this branch; the others keep using head office or their own rate.' : 'These are the selling rates this branch uses.'}
          </p>
        </div>
        {mine.length > 1 && (
          <label className="text-sm">Branch <select value={branchId} onChange={e => { setPicked(e.target.value); setEdit(null); }} className="ml-2 rounded border border-line bg-surface px-2 py-1">
            {mine.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select></label>)}
      </div>
      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted">
            <th className="p-3 font-medium">Grade</th><th className="p-3 text-right font-medium">{branch.name} uses</th><th className="p-3 font-medium">Source</th>{canBranch && <th className="p-3" />}
          </tr></thead>
          <tbody>{sale.map(g => {
            const c = data?.[g.key]?.SALE, own = c?.source === 'BRANCH';
            return (
              <tr key={g.key} className="border-b border-line last:border-0 align-top">
                <td className="p-3 font-medium">{g.label}</td>
                <td className="p-3 text-right"><div className={`num font-semibold ${c ? '' : 'text-muted'}`}>{isLoading ? '…' : c ? formatINR(c.ratePerGramPaise) : 'not set'}</div>{c && <div className="text-xs text-muted">{dateTimeIST(c.at)}</div>}</td>
                <td className="p-3 text-xs">
                  {c && (own ? <><span className="rounded bg-gold-wash px-1.5 py-0.5 font-medium text-gold-deep">Branch rate</span>{c.global && <div className="mt-1 text-muted">Head office: {formatINR(c.global.ratePerGramPaise)}</div>}</>
                    : <span className="text-muted">Head-office rate</span>)}
                </td>
                {canBranch && (
                  <td className="p-3 text-right whitespace-nowrap">
                    <Button type="button" onClick={() => setEdit(g)}>{own ? 'Change' : 'Set branch rate'}</Button>
                    {own && <Button type="button" className="ml-2" busy={revert.isPending && revert.variables?.key === g.key} onClick={() => revert.mutate(g)}>Use head-office rate</Button>}
                  </td>)}
              </tr>);
          })}</tbody>
        </table>
      </div>
      {revert.error && <p className="mt-2 text-sm text-danger">{(revert.error as Error).message}</p>}
      {edit && canBranch && <RateEditor key={`${branchId}${edit.key}`} g={edit} kind="SALE" branchId={branchId} branchName={branch.name} onDone={() => setEdit(null)} />}
      {user.role !== 'STAFF' && <RateHistory branchId={branchId} />}
    </section>
  );
}

function RateHistory({ branchId }: { branchId: string }) {
  const h = useQuery({ queryKey: ['rate-history', branchId], queryFn: () => api<{ items: any[] }>('/rates/history', { query: { branchId, kind: 'SALE', limit: 15 } }) });
  if (!h.data?.items?.length) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-medium">Recent selling-rate changes</h3>
      <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-2 font-medium">When</th><th className="p-2 font-medium">Grade</th><th className="p-2 text-right font-medium">Rate /g</th><th className="p-2 font-medium">Set for</th><th className="p-2 font-medium">Reason</th></tr></thead>
          <tbody>{h.data.items.map((r: any) => (
            <tr key={r._id} className="border-b border-line last:border-0">
              <td className="p-2 whitespace-nowrap">{dateTimeIST(r.at)}</td><td className="p-2">{gradeLabel(r.metal, r.karat)}</td>
              <td className="p-2 text-right num">{formatINR(r.ratePerGramPaise)}</td>
              <td className="p-2">{!r.branchId ? 'Head office (all branches)' : r.inherit ? 'This branch — back to head office' : 'This branch only'}</td>
              <td className="p-2 text-muted">{r.reason}</td>
            </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RateEditor({ g, kind, branchId, branchName, onDone }: { g: Grade; kind: RateKind; branchId?: string; branchName?: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [rupees, setRupees] = useState(''), [reason, setReason] = useState(''), [confirm, setConfirm] = useState(false), [needsConfirm, setNeedsConfirm] = useState(false);
  const save = useMutation({
    mutationFn: () => api(branchId ? `/rates/branch/${branchId}` : '/rates', {
      body: { metal: g.metal, ...(g.karat && { karat: g.karat }), ...(!branchId && { kind }), ratePerGramPaise: rupeesToPaise(Number(rupees)), reason, ...(confirm && { confirmLargeChange: true }) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['rates'] }); qc.invalidateQueries({ queryKey: ['rate-history'] }); onDone(); },
    onError: e => { if (e instanceof ApiError && /more than 10%/.test(e.message)) setNeedsConfirm(true); },
  });
  const valid = Number(rupees) > 0 && reason.trim().length >= 3;
  return (
    <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="mt-5 rounded-lg border border-gold bg-gold-wash p-5">
      <h2 className="font-medium">{g.label} · {KIND_LABEL[kind]}{branchName ? ` · ${branchName} only` : ' · all branches without their own rate'}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="New rate (₹ per gram)"><Input autoFocus inputMode="decimal" value={rupees} onChange={e => setRupees(e.target.value)} placeholder="e.g. 7450.00" /></Field>
        <Field label="Reason" hint="Kept in the rate history"><Input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Morning market rate" /></Field>
      </div>
      {needsConfirm && (
        <label className="mt-4 flex items-start gap-2 text-sm text-warn">
          <input type="checkbox" className="mt-1" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
          This is more than 10% different from the current rate. Tick to confirm it is correct.
        </label>)}
      {save.error && !needsConfirm && <p className="mt-3 text-sm text-danger">{(save.error as Error).message}</p>}
      <div className="mt-5 flex gap-3">
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!valid || (needsConfirm && !confirm)}>Save rate</Button>
        <Button type="button" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
