import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { dateTimeIST, formatINR, grams } from '@/lib/format';
import { useBranches } from '@/lib/hooks';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/Button';
import { GOLD_KIND } from './GoldTab';

/** Owner / admin: gold entitlements by branch — issued, used and still owed — and every entitlement. */
export function GoldPage() {
  const user = useAuth(s => s.user)!, { data: all } = useBranches();
  const mine = (all ?? []).filter(b => user.role === 'ADMIN' || user.branchIds.includes(b._id));
  const [branchId, setBranchId] = useState(''), [type, setType] = useState(''), [status, setStatus] = useState('ACTIVE'), [page, setPage] = useState(1);
  const sum = useQuery({ queryKey: ['gold-summary', branchId], queryFn: () => api<any[]>('/gold/summary', { query: { branchId: branchId || undefined } }) });
  const list = useQuery({ queryKey: ['gold-list', branchId, type, status, page], queryFn: () => api<any>('/gold/entitlements', { query: { branchId: branchId || undefined, type: type || undefined, status: status || undefined, page, limit: 20 } }) });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));
  const sel = 'rounded border border-line bg-surface px-2 py-1 text-sm';
  return (
    <div className="mx-auto max-w-6xl p-6">
      <h1 className="font-display text-2xl">Gold entitlements</h1>
      <p className="text-sm text-muted">Dairy savings converted to gold and rate-locked advances. Each one keeps the rate of the day it was made.</p>
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        {mine.length > 1 && <select aria-label="Branch" className={sel} value={branchId} onChange={e => { setBranchId(e.target.value); setPage(1); }}><option value="">{user.role === 'ADMIN' ? 'All branches' : 'All my branches'}</option>{mine.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}</select>}
        <select aria-label="Type" className={sel} value={type} onChange={e => { setType(e.target.value); setPage(1); }}><option value="">All types</option><option value="DAIRY_CONVERSION">Dairy converted</option><option value="LOCKED_ADVANCE">Rate-locked advance</option></select>
        <select aria-label="Status" className={sel} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option><option value="ACTIVE">Gold left</option><option value="EXHAUSTED">Fully used</option><option value="REVERSED">Reversed</option></select>
      </div>

      <h2 className="mt-6 font-medium">By branch</h2>
      <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Branch</th><th className="p-3 font-medium">Purity</th><th className="p-3 text-right font-medium">Entitlements</th><th className="p-3 text-right font-medium">Money locked</th><th className="p-3 text-right font-medium">Gold issued</th><th className="p-3 text-right font-medium">Used</th><th className="p-3 text-right font-medium">Still owed</th></tr></thead>
        <tbody>{(sum.data ?? []).map(r => <tr key={`${r.branchId}${r.karat}`} className="border-b border-line last:border-0"><td className="p-3">{r.branchName}</td><td className="p-3">{r.karat}K</td><td className="p-3 text-right num">{r.lots}</td><td className="p-3 text-right num">{formatINR(r.amountPaise)}</td><td className="p-3 text-right num">{grams(r.issuedMg)}</td><td className="p-3 text-right num">{grams(r.redeemedMg)}</td><td className="p-3 text-right num font-semibold">{grams(r.remainingMg)}</td></tr>)}
          {sum.data && sum.data.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted">Nothing yet.</td></tr>}</tbody></table></div>

      <h2 className="mt-8 font-medium">All entitlements</h2>
      <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Entitlement</th><th className="p-3 font-medium">Customer</th><th className="p-3 font-medium">Purity</th><th className="p-3 text-right font-medium">Locked rate</th><th className="p-3 text-right font-medium">Amount</th><th className="p-3 text-right font-medium">Original</th><th className="p-3 text-right font-medium">Left</th><th className="p-3 font-medium">Status</th></tr></thead>
        <tbody>{(list.data?.items ?? []).map((l: any) => <tr key={l._id} className="border-b border-line last:border-0">
          <td className="p-3">{l.entitlementNo}<div className="text-xs text-muted">{GOLD_KIND[l.type]} · {dateTimeIST(l.createdAt)}</div></td>
          <td className="p-3"><Link to={`/customers/${l.customerId}`} className="underline">{l.customer?.name ?? 'Customer'}</Link></td><td className="p-3">{l.karat}K</td>
          <td className="p-3 text-right num">{formatINR(l.ratePerGramPaise)}/g</td><td className="p-3 text-right num">{formatINR(l.amountPaise)}</td><td className="p-3 text-right num">{grams(l.goldMg)}</td><td className="p-3 text-right num font-semibold">{grams(l.remainingMg)}</td>
          <td className="p-3 text-xs">{l.status === 'ACTIVE' ? 'Gold left' : l.status === 'EXHAUSTED' ? 'Fully used' : 'Reversed'}</td></tr>)}
          {list.data && list.data.items.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted">No entitlements match.</td></tr>}</tbody></table></div>
      <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
    </div>);
}
