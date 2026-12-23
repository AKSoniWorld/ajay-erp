import { NewItem, newItemProblem, newRecordId } from '@ajay/shared';
import { useState } from 'react';
import { rupeesToPaise } from '@/lib/format';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PhotoPick } from '@/components/ui/PhotoPick';
import { HuidText, readHuids } from '@/features/huid/Huid';
import { CartLine, gToMg, num } from './types';

/** Pieces of one new item that can be on a bill. */
const MOST = 100;
const back = (n: number | undefined, by: number) => (n ? String(n / by) : '');

/** An item that is not in the system, sold with its basic details. `line` = change one that is on the bill already. */
export function NewItemDialog({ line, offline, onSave, onClose }: { line?: CartLine; offline?: boolean; onSave: (l: CartLine) => void; onClose: () => void }) {
  const o = line?.newItem;
  const [f, setF] = useState({ name: o?.name ?? '', metal: o?.metal ?? 'GOLD', karat: String(o?.karat ?? 22), purity: String(o?.purityPct ?? 92.5), gross: back(o?.grossMg, 1000), net: o && o.netMg !== o.grossMg ? back(o.netMg, 1000) : '',
    qty: String(line?.qty ?? 1), makingType: line?.makingType ?? 'PER_GRAM', making: back(line?.makingValue, 100), stone: back(o?.stoneValuePaise, 100), hsn: o?.hsn ?? '', huid: (line?.huids ?? []).join(' ') });
  const [photo, setPhoto] = useState<string[]>(line?.photo ? [line.photo] : []);
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  const gross = gToMg(f.gross), item: NewItem = { name: f.name.trim(), metal: f.metal as NewItem['metal'], ...(f.metal === 'GOLD' ? { karat: Number(f.karat) as 22 } : { purityPct: Math.round(num(f.purity) * 100) / 100 }), grossMg: gross, netMg: f.net ? gToMg(f.net) : gross,
    ...(num(f.stone) > 0 && { stoneValuePaise: rupeesToPaise(num(f.stone)) }), ...(f.hsn && { hsn: f.hsn }) };
  const qty = Number(f.qty) || 0, huids = f.metal === 'DIAMOND' ? { list: [], bad: [], twice: [] } : readHuids(f.huid);
  const problem = newItemProblem(item) ?? (qty < 1 || qty > MOST ? `Pieces: 1 to ${MOST}` : null) ?? (f.hsn && !/^\d{4,8}$/.test(f.hsn) ? 'HSN has 4 to 8 digits' : null)
    ?? (huids.bad.length || huids.twice.length ? 'Check the HUID numbers' : huids.list.length > qty ? `${huids.list.length} HUID numbers for ${qty} piece(s)` : null);
  const save = () => onSave({ productId: line?.productId ?? newRecordId(), name: item.name, sku: 'Not in the system', metal: item.metal, karat: item.karat, netMg: item.netMg!, qty, stock: MOST, newItem: item,
    makingType: f.makingType as CartLine['makingType'], makingValue: Math.round(Math.max(0, num(f.making)) * 100), ...(huids.list.length && { huids: huids.list }), ...(photo[0] && { photo: photo[0] }) });
  return (
    <Modal title={line ? 'Change the item' : 'Item not in the system'} onClose={onClose}>
      <p className="text-sm text-muted">Type the basic details. The price comes from today's rate, like for every other item. The item is recorded when the bill is finished.</p>
      <Field label="Name"><Input autoFocus value={f.name} maxLength={80} onChange={e => set('name', e.target.value)} placeholder="e.g. Gold ring" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Metal"><select className={inputCls} value={f.metal} onChange={e => set('metal', e.target.value)}><option value="GOLD">Gold</option><option value="SILVER">Silver</option><option value="DIAMOND">Diamond</option></select></Field>
        {f.metal === 'GOLD' ? <Field label="Karat"><select className={inputCls} value={f.karat} onChange={e => set('karat', e.target.value)}><option value="24">24K</option><option value="22">22K</option><option value="18">18K</option></select></Field>
          : <Field label="Purity %"><Input inputMode="decimal" value={f.purity} onChange={e => set('purity', e.target.value)} /></Field>}
        <Field label="Gross weight (g)"><Input inputMode="decimal" value={f.gross} onChange={e => set('gross', e.target.value)} /></Field>
        <Field label="Net weight (g)"><Input inputMode="decimal" value={f.net} onChange={e => set('net', e.target.value)} placeholder="same as gross" /></Field>
        <Field label="Making charge"><select className={inputCls} value={f.makingType} onChange={e => set('makingType', e.target.value)}><option value="PER_GRAM">₹ per gram</option><option value="FLAT">Fixed ₹</option><option value="PERCENT">% of metal</option></select></Field>
        <Field label={f.makingType === 'PERCENT' ? 'Making (%)' : 'Making (₹)'}><Input inputMode="decimal" value={f.making} onChange={e => set('making', e.target.value)} placeholder="0" /></Field>
        <Field label="Stone value (₹)"><Input inputMode="decimal" value={f.stone} onChange={e => set('stone', e.target.value)} placeholder="0" /></Field>
        <Field label="Pieces"><Input inputMode="numeric" value={f.qty} onChange={e => set('qty', e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      {f.metal !== 'DIAMOND' && <HuidText value={f.huid} onChange={v => set('huid', v)} label="HUID number (optional)" />}
      <Field label="HSN code (optional)"><Input inputMode="numeric" value={f.hsn} maxLength={8} onChange={e => set('hsn', e.target.value)} placeholder="7113" /></Field>
      <div><div className="mb-1 text-sm font-medium">Photo (optional)</div><PhotoPick photos={photo} onChange={setPhoto} max={1} offline={offline} /></div>
      {problem && f.name && f.gross && <p className="text-sm text-warn">{problem}</p>}
      <Button variant="primary" className="w-full" disabled={!!problem} onClick={save}>{line ? 'Save' : 'Put on the bill'}</Button>
    </Modal>);
}
