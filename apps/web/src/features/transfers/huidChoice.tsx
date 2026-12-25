import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { huidsAt } from '@/features/huid/Huid';

interface Item { productId: string; name: string; qty: number }

/** Which HUIDs travel with the pieces that leave a branch. Nothing has to be chosen when all pieces go or none has a HUID. */
export function useHuidChoice(items: Item[], fromBranchId: string, enabled: boolean) {
  const [picked, setPicked] = useState<Record<string, string[]>>({}), [plain, setPlain] = useState<Record<string, boolean>>({});      // plain: the pieces without a chosen HUID really have none
  const ids = items.map(i => String(i.productId));
  const q = useQuery({ queryKey: ['huid', 'leaving', fromBranchId, ids.join()], enabled: enabled && !!fromBranchId && ids.length > 0, staleTime: 0,
    queryFn: async () => Object.fromEntries(await Promise.all(ids.map(async id => [id, await huidsAt(id, fromBranchId)] as const))) as Record<string, string[]> });
  const here = (i: Item): string[] => q.data?.[String(i.productId)] ?? [];
  const chosen = (i: Item): string[] => (picked[String(i.productId)] ?? (here(i).length <= i.qty ? here(i) : [])).slice(0, i.qty);
  const toggle = (i: Item, h: string) => { const now = chosen(i); setPicked(p => ({ ...p, [String(i.productId)]: now.includes(h) ? now.filter(x => x !== h) : now.length < i.qty ? [...now, h] : now })); };
  /** Some HUIDs would stay behind although more pieces go: that is right only when those pieces carry no HUID. */
  const missing = (i: Item) => (here(i).length > chosen(i).length && chosen(i).length < i.qty ? i.qty - chosen(i).length : 0);
  const withHuid = enabled ? items.filter(i => here(i).length > 0) : [];
  return { here, chosen, toggle, missing, withHuid, plain, setPlain, error: q.error as Error | null,
    ready: !ids.length || (!!q.data && withHuid.every(i => missing(i) === 0 || plain[String(i.productId)])),
    body: () => withHuid.map(i => ({ productId: String(i.productId), huids: chosen(i) })) };
}

export function HuidChoice({ c }: { c: ReturnType<typeof useHuidChoice> }) {
  return (<>
    {c.withHuid.map(i => { const id = String(i.productId), on = c.chosen(i), left = c.missing(i); return (
      <div key={id} className="rounded border border-line p-2 text-xs">
        <div className="font-medium">{i.name}: which HUIDs go? ({on.length} of {i.qty} chosen)</div>
        <div className="mt-1 flex flex-wrap gap-1">{c.here(i).map(h => <button key={h} type="button" aria-pressed={on.includes(h)} onClick={() => c.toggle(i, h)} className={`num rounded border px-1.5 py-0.5 ${on.includes(h) ? 'border-gold bg-gold-wash text-gold-deep' : 'border-line'}`}>{h}</button>)}</div>
        {left > 0 && <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={!!c.plain[id]} onChange={e => c.setPlain(p => ({ ...p, [id]: e.target.checked }))} />The other {left} piece{left > 1 ? 's have' : ' has'} no HUID</label>}
      </div>); })}
    {c.error && <p className="text-sm text-danger" role="alert">Could not load the HUIDs: {c.error.message}</p>}
  </>);
}
