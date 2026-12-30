import { NewItem, OrderItem, hasPermission, orderItemProblem } from '@ajay/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { addDaysIST, formatINR, rupeesToPaise, todayIST } from '@/lib/format';
import { useActiveBranch } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PayModeOptions, refHint } from '@/components/ui/PayMode';
import { PhotoPick } from '@/components/ui/PhotoPick';
import { UnsureWindow } from '@/components/ui/UnsureEntry';
import { CustomerPicker } from '@/features/pos/CustomerPicker';
import { CustomerLite, gToMg, num } from '@/features/pos/types';
import { useRates } from '@/features/rates/useRates';
import { useSaveOnce } from '@/offline/saveOnce';

const back = (n: number | undefined, by: number) => (n ? String(n / by) : '');
/** The karigars who can be given work. */
export const useKarigars = (enabled = true) => useQuery({ queryKey: ['karigars', 'active'], enabled, queryFn: async (): Promise<any[]> => (await api<{ items: any[] }>('/karigars', { query: { limit: 100 } })).items.filter(k => k.active !== false) });

/** Takes a new order, or changes the details of one that is not billed yet. */
export function OrderForm({ order, onClose, onSaved }: { order?: any; onClose: () => void; onSaved: (o: any) => void }) {
  const role = useAuth(s => s.user!.role), branch = useActiveBranch(), rates = useRates(), canKarigar = !order && hasPermission(role, 'karigar.manage'), karigars = useKarigars(canKarigar);
  const i: OrderItem | undefined = order?.item, made = order?.status === 'READY';
  const [customer, setCustomer] = useState<CustomerLite | null>(null), [designs, setDesigns] = useState<string[]>(order?.designs ?? []);
  const [f, setF] = useState({ name: i?.name ?? '', metal: i?.metal ?? 'GOLD', karat: String(i?.karat ?? 22), purity: String(i?.purityPct ?? 92.5), pieces: String(i?.pieces ?? 1), weight: back(i?.weightMg, 1000),
    cost: back(order?.estimatePaise, 100), day: order?.deliveryDate ?? '', remark: order?.remark ?? '', advance: '', mode: 'CASH', ref: '', karigarId: '' });
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  const weightMg = gToMg(f.weight), cost = rupeesToPaise(num(f.cost)), advance = rupeesToPaise(num(f.advance)), today = todayIST();
  const item: OrderItem = { name: f.name.trim(), metal: f.metal as OrderItem['metal'], ...(f.metal === 'GOLD' ? { karat: Number(f.karat) as NewItem['karat'] } : { purityPct: Math.round(num(f.purity) * 100) / 100 }), pieces: Number(f.pieces) || 0, ...(weightMg > 0 && { weightMg }) };
  const rate = rates.data?.[f.metal === 'GOLD' ? `GOLD_${f.karat}K` : 'SILVER']?.SALE?.ratePerGramPaise, metalPaise = rate && weightMg > 0 ? Math.round((weightMg * rate) / 1000) : 0;
  const problem = (!order && !customer ? 'Choose the customer' : null) ?? (made ? null : orderItemProblem(item)) ?? (!f.day ? 'Choose the delivery date' : f.day < today && f.day !== order?.deliveryDate ? 'The delivery date is in the past' : null);
  const details = () => ({ estimatePaise: cost || null, deliveryDate: f.day, remark: f.remark.trim(), designs });

  const create = useSaveOnce({ path: '/orders', onSuccess: onSaved, text: () => `Custom order for ${customer?.name}: ${item.name}${advance > 0 ? `, advance ${formatINR(advance)} (${f.mode})` : ''}`,
    body: () => ({ branchId: branch!._id, customerId: customer!._id, item, ...details(), ...(advance > 0 && { advance: { amountPaise: advance, mode: f.mode, ...(f.ref.trim() && { ref: f.ref.trim() }) } }), ...(f.karigarId && { karigarId: f.karigarId }) }) });
  const change = useMutation({ mutationFn: () => api(`/orders/${order._id}`, { method: 'PATCH', body: { ...(!made && { item }), ...details() } }), onSuccess: onSaved });
  const save = order ? change : create, title = order ? `Change ${order.orderNo}` : 'New custom order';
  if (create.unsure) return <UnsureWindow title={title} u={create.unsure} onClose={onClose} />;
  return (
    <Modal title={title} onClose={onClose}>
      {!order && <CustomerPicker value={customer} onChange={setCustomer} />}
      {!made && <>
        <Field label="What is to be made"><Input value={f.name} maxLength={80} onChange={e => set('name', e.target.value)} placeholder="e.g. Bridal ring" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Metal"><select className={inputCls} value={f.metal} onChange={e => set('metal', e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option></select></Field>
          {f.metal === 'GOLD' ? <Field label="Karat"><select className={inputCls} value={f.karat} onChange={e => set('karat', e.target.value)}><option value="24">24K</option><option value="22">22K</option><option value="18">18K</option></select></Field>
            : <Field label="Purity %"><Input inputMode="decimal" value={f.purity} onChange={e => set('purity', e.target.value)} /></Field>}
          <Field label="Estimated weight (g)"><Input inputMode="decimal" value={f.weight} onChange={e => set('weight', e.target.value)} placeholder={Number(f.pieces) > 1 ? 'all pieces' : '0.000'} /></Field>
          <Field label="Pieces"><Input inputMode="numeric" value={f.pieces} onChange={e => set('pieces', e.target.value.replace(/\D/g, ''))} /></Field>
        </div></>}
      <Field label="Estimated cost (₹)" hint={metalPaise ? `Metal at today's rate: ${formatINR(metalPaise, { decimals: false })}. Making charge${branch?.gstRegistered === false ? ' comes' : ' and GST come'} on top.` : undefined}><Input inputMode="decimal" value={f.cost} onChange={e => set('cost', e.target.value)} placeholder="0" /></Field>
      <div>
        <Field label="Delivery date"><Input type="date" min={today} value={f.day} onChange={e => set('day', e.target.value)} /></Field>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">{[7, 15, 30].map(n => <button key={n} type="button" className={`rounded-full border px-3 py-1.5 ${f.day === addDaysIST(today, n) ? 'border-gold bg-gold-wash' : 'border-line'}`} onClick={() => set('day', addDaysIST(today, n))}>{n} days</button>)}</div>
      </div>
      <div><div className="mb-1 text-sm font-medium">Sample designs</div><PhotoPick photos={designs} onChange={setDesigns} max={8} label="Add photo of the design" /></div>
      <Field label="Remark (optional)"><textarea className={inputCls} rows={2} maxLength={500} value={f.remark} onChange={e => set('remark', e.target.value)} placeholder="Size, stones, name to engrave…" /></Field>
      {!order && <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Advance (₹)"><Input inputMode="decimal" value={f.advance} onChange={e => set('advance', e.target.value)} placeholder="0" /></Field>
          <Field label="Paid by"><select className={inputCls} value={f.mode} onChange={e => set('mode', e.target.value)}><PayModeOptions /></select></Field>
        </div>
        {advance > 0 && f.mode !== 'CASH' && <Field label={`${refHint(f.mode)} (optional)`}><Input value={f.ref} maxLength={60} onChange={e => set('ref', e.target.value)} /></Field>}
        {canKarigar && (karigars.data?.length ?? 0) > 0 && <Field label="Give to karigar"><select className={inputCls} value={f.karigarId} onChange={e => set('karigarId', e.target.value)}><option value="">Later</option>{karigars.data!.map(k => <option key={k._id} value={k._id}>{k.name}</option>)}</select></Field>}</>}
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      {problem && <p className="text-sm text-muted">{problem}.</p>}
      <Button variant="primary" className="w-full" busy={save.isPending} disabled={!!problem || !branch} onClick={() => save.mutate()}>{order ? 'Save' : 'Save the order'}</Button>
    </Modal>);
}
