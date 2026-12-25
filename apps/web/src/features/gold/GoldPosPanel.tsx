import { formatINR, grams } from '@/lib/format';
import { inputCls } from '@/components/ui/Field';
import { num } from '@/features/pos/types';

export interface GoldRow { entitlementId: string; text: string }   // grams typed by the owner
export const gramsToMg = (t: string) => Math.max(0, Math.round(num(t) * 1000));

/** Gold entitlement the customer wants to use on this bill. Valued at the bill's rate for that purity; limited to the same-purity gold on the bill. */
export function GoldPanel({ lots, rows, onChange, capacityMg, resolved }: {
  lots: any[]; rows: GoldRow[]; onChange: (r: GoldRow[]) => void; capacityMg: Record<number, number>; resolved: any[];
}) {
  const row = (id: string) => rows.find(r => r.entitlementId === id) ?? { entitlementId: id, text: '' };
  const set = (id: string, text: string) => onChange([...rows.filter(r => r.entitlementId !== id), { entitlementId: id, text }]);
  /** Most that can still be taken from this lot: what is left in it, and what is left of the bill's gold of that purity after the other lots. */
  const room = (l: any) => {
    const others = lots.filter(x => x._id !== l._id && x.karat === l.karat).reduce((s, x) => s + gramsToMg(row(x._id).text), 0);
    return Math.max(0, Math.min(l.remainingMg, (capacityMg[l.karat] ?? 0) - others));
  };
  return (
    <section>
      <div className="mb-2 text-sm font-medium">Gold entitlement</div>
      <div className="space-y-3">
        {lots.map(l => {
          const r = row(l._id), mg = gramsToMg(r.text), hit = resolved.find(x => x.entitlementId === l._id), cap = room(l);
          return (
            <div key={l._id} className="rounded border border-line bg-paper p-3">
              <div className="flex justify-between text-sm"><span>{l.entitlementNo} · {l.karat}K</span><span className="text-muted">{grams(l.remainingMg)} left</span></div>
              <div className="text-xs text-muted">locked at {formatINR(l.ratePerGramPaise)}/g · issued {formatINR(l.amountPaise)}</div>
              <div className="mt-2 flex gap-2">
                <input aria-label={`Grams to use from ${l.entitlementNo}`} inputMode="decimal" placeholder="grams to use" value={r.text} onChange={e => set(l._id, e.target.value)} className={`${inputCls} num`} />
                <button type="button" className="whitespace-nowrap text-sm text-gold-deep underline disabled:text-muted disabled:no-underline" disabled={cap < 1} onClick={() => set(l._id, (cap / 1000).toFixed(3))}>Use max</button>
              </div>
              {mg > l.remainingMg && <p className="mt-1 text-sm text-danger">More than is left.</p>}
              {hit && <p className="mt-1 text-xs text-muted">Worth {formatINR(hit.valuePaise)} at today's {formatINR(hit.invoiceRatePaise)}/g</p>}
              {(capacityMg[l.karat] ?? 0) === 0 && <p className="mt-1 text-xs text-warn">No {l.karat}K gold on this bill yet.</p>}
            </div>);
        })}
      </div>
    </section>);
}
