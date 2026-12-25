import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { openPdf } from '@/lib/files';
import { dateTimeIST, formatINR, grams } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Money } from '@/components/ui/Money';
import { AdjustGoldDialog, ReverseGoldDialog } from './GoldDialogs';

export const GOLD_KIND: Record<string, string> = {
  DAIRY_CONVERSION: 'Dairy converted to gold', LOCKED_ADVANCE: 'Gold rate-locked advance', INVOICE: 'Used on a bill', REVERSAL: 'Reversed', MANUAL: 'Correction',
};

/** The customer's gold: what they hold per purity, each lot with its own locked rate, and the full history. */
export function GoldTab({ customerId, isAdmin }: { customerId: string; isAdmin: boolean }) {
  const qc = useQueryClient(), [page, setPage] = useState(1), [dlg, setDlg] = useState<null | { kind: 'reverse' | 'adjust'; lot: any }>(null);
  const bal = useQuery({ queryKey: ['gold-balance', customerId], queryFn: () => api<any>(`/customers/${customerId}/gold`) });
  const st = useQuery({ queryKey: ['gold-statement', customerId, page], queryFn: () => api<any>(`/customers/${customerId}/gold/statement`, { query: { page, limit: 15 } }), placeholderData: keepPreviousData });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['gold-balance', customerId] }); qc.invalidateQueries({ queryKey: ['gold-statement', customerId] }); qc.invalidateQueries({ queryKey: ['cust-account-page', customerId] }); setDlg(null); };
  const b = bal.data, items: any[] = st.data?.items ?? [], pages = Math.max(1, Math.ceil((st.data?.total ?? 0) / 15));
  return (
    <div className="mt-3 space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {[22, 18].map(k => { const g = b?.byKarat?.find((x: any) => x.karat === k);
          return <div key={k} className="rounded-lg border border-line bg-paper p-4"><div className="text-sm text-muted">{k} Karat gold held</div>
            <div className="mt-1 text-2xl font-semibold num">{grams(g?.remainingMg ?? 0)}</div>
            <div className="text-xs text-muted">issued {grams(g?.issuedMg ?? 0)} · used {grams(g?.redeemedMg ?? 0)}</div></div>; })}
      </div>

      <div>
        <h3 className="text-sm font-medium">Gold entitlements still to use</h3>
        <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">Entitlement</th><th className="p-3 font-medium">Purity</th><th className="p-3 text-right font-medium">Locked rate</th><th className="p-3 text-right font-medium">Original</th><th className="p-3 text-right font-medium">Left</th><th className="p-3 font-medium">Branch</th><th className="p-3" /></tr></thead>
          <tbody>{(b?.lots ?? []).map((l: any) => (
            <tr key={l._id} className="border-b border-line last:border-0">
              <td className="p-3">{l.entitlementNo}<div className="text-xs text-muted">{GOLD_KIND[l.type]} · {dateTimeIST(l.createdAt)}</div></td>
              <td className="p-3">{l.karat}K</td><td className="p-3 text-right num">{formatINR(l.ratePerGramPaise)}/g</td>
              <td className="p-3 text-right num">{grams(l.goldMg)}<div className="text-xs text-muted">{formatINR(l.amountPaise)}</div></td>
              <td className="p-3 text-right num font-semibold">{grams(l.remainingMg)}</td><td className="p-3 text-muted">{l.branchName}</td>
              <td className="p-3 text-right whitespace-nowrap"><Button variant="ghost" onClick={() => openPdf(`/gold/entitlements/${l._id}/receipt/pdf`)}>Receipt</Button>
                {isAdmin && <><Button variant="ghost" onClick={() => setDlg({ kind: 'adjust', lot: l })}>Correct</Button>{l.redeemedMg === 0 && <Button variant="ghost" onClick={() => setDlg({ kind: 'reverse', lot: l })}>Reverse</Button>}</>}</td></tr>))}
            {bal.data && !b?.lots?.length && <tr><td colSpan={7} className="p-6 text-center text-muted">No gold waiting to be used.</td></tr>}</tbody></table></div>
      </div>

      <div>
        <h3 className="text-sm font-medium">Gold history</h3>
        <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-paper"><table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">Entry</th><th className="p-3 text-right font-medium">Amount</th><th className="p-3 text-right font-medium">Locked rate</th><th className="p-3 text-right font-medium">Gold</th><th className="p-3 text-right font-medium">Left in lot</th><th className="p-3 font-medium">Bill</th><th className="p-3 font-medium">Branch · by</th></tr></thead>
          <tbody>{items.map(e => (
            <tr key={e._id} className="border-b border-line last:border-0 align-top">
              <td className="p-3 text-muted whitespace-nowrap">{dateTimeIST(e.at)}</td>
              <td className="p-3">{GOLD_KIND[e.kind] ?? e.kind} · {e.karat}K<div className="text-xs text-muted">{e.entitlementNo}</div>{e.note && <div className="text-xs text-muted">{e.note}</div>}</td>
              <td className="p-3 text-right"><Money paise={e.kind === 'INVOICE' ? e.invoiceValuePaise : e.valuePaise} />{e.kind === 'INVOICE' && <div className="text-xs text-muted">at {formatINR(e.invoiceRatePaise)}/g</div>}</td>
              <td className="p-3 text-right num">{formatINR(e.lockedRatePaise)}</td>
              <td className={`p-3 text-right num ${e.direction === 'DEBIT' ? 'text-warn' : ''}`}>{e.direction === 'DEBIT' ? '−' : '+'}{grams(e.goldMg)}</td>
              <td className="p-3 text-right num">{grams(e.balanceAfterMg)}</td>
              <td className="p-3">{e.invoiceId ? <Link to={`/invoices/${e.invoiceId}`} className="underline">{e.invoiceNumber}</Link> : ''}</td>
              <td className="p-3 text-xs text-muted">{e.branchName}<div>{e.userName}</div></td></tr>))}
            {!st.isLoading && items.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-muted">No gold activity yet.</td></tr>}</tbody></table></div>
        <div className="mt-3 flex items-center justify-end gap-2 text-sm text-muted"><Button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>Page {page} of {pages}<Button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</Button></div>
      </div>
      {dlg?.kind === 'reverse' && <ReverseGoldDialog lot={dlg.lot} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg?.kind === 'adjust' && <AdjustGoldDialog lot={dlg.lot} onClose={() => setDlg(null)} onDone={refresh} />}
    </div>);
}
