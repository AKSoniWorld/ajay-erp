import { GROUP_LABEL, GROUPS, type Group, hasPermission, makingInWords, METAL_LABEL, type Metal, METALS, codePrefix, nameFor } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { rupeesToPaise } from '@/lib/format';
import { useActiveBranch, useBranches } from '@/lib/hooks';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { num } from '@/features/pos/types';
import { HuidPanel, HuidText, readHuids } from '@/features/huid/Huid';
import { UnsureEntry } from '@/components/ui/UnsureEntry';
import { photoForm } from '@/lib/photo';
import { newId } from '@/offline/db';
import { useSaveOnce } from '@/offline/saveOnce';
import { VendorField } from '@/features/suppliers/VendorField';
import { ItemSource } from './ItemSource';
import { TagDialog } from './TagDialog';

const blank = { name: '', shortName: '', group: '', categoryId: '', subcategoryId: '', supplierId: '', metal: 'GOLD', karat: '22', purity: '92.5', gross: '', net: '', makingType: 'PER_GRAM', making: '', customMaking: false, stone: '', hsn: '', openingQty: '', huidRequired: false, description: '' };
type F = typeof blank;
const mg = (s: string) => Math.round(num(s) * 1000);

export function ProductForm() {
  const { id } = useParams(), [sp] = useSearchParams(), nav = useNavigate(), qc = useQueryClient();
  const role = useAuth(s => s.user!.role), branch = useActiveBranch(), { data: branches } = useBranches();
  const canWrite = hasPermission(role, 'product.write'), canStock = hasPermission(role, 'inventory.write'), canVendor = hasPermission(role, 'supplier.manage');
  
  const [f, setF] = useState<F>(blank), [qr, setQr] = useState(''), [tag, setTag] = useState(false), [err, setErr] = useState('');
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [showNewSubcategory, setShowNewSubcategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [newSubcategory, setNewSubcategory] = useState('');

  const set = (k: keyof F, v: string) => setF(x => ({ ...x, [k]: v }));

  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<any[]>('/categories') });
  const place = f.group ? `${f.metal}-${f.group}` : '';
  const addCategory = useMutation({
    mutationFn: () => api<any>('/categories', { body: { name: newCategory.trim(), places: [place] } }),     // one that exists for gold already is then offered for silver too
    onSuccess: async created => { await cats.refetch(); setF(x => ({ ...x, categoryId: created._id, subcategoryId: '' })); setNewCategory(''); setShowNewCategory(false); setErr(''); },
    onError: e => setErr((e as Error).message),
  });
  const addSubcategory = useMutation({
    mutationFn: () => api<any>('/subcategories', { body: { name: newSubcategory.trim(), categoryId: f.categoryId, ...(place && { places: [place] }) } }),
    onSuccess: async created => { await cats.refetch(); setF(x => ({ ...x, subcategoryId: created._id })); setNewSubcategory(''); setShowNewSubcategory(false); setErr(''); },
    onError: e => setErr((e as Error).message),
  });
  const product = useQuery({ queryKey: ['product', id], queryFn: () => api(`/products/${id}`), enabled: !!id });
  const p = product.data;
  const loaded = useRef<{ id?: string; f: F }>({ f });
  useEffect(() => {
    if (!p) return;
    const now: F = { name: p.name, shortName: p.shortName ?? '', group: p.group ?? '', categoryId: p.categoryId, subcategoryId: p.subcategoryId ?? '', supplierId: p.supplierId ?? '', metal: p.metal, karat: String(p.karat ?? 22),
      purity: String(p.purityPct ?? 92.5), gross: String(p.grossMg / 1000), net: String(p.netMg / 1000), makingType: p.makingType,
      making: p.customMaking === false ? '' : String(p.makingValue / 100), customMaking: p.customMaking !== false, stone: String((p.stoneValuePaise ?? 0) / 100), hsn: p.hsn ?? '', openingQty: '', huidRequired: !!p.huidRequired, description: p.description ?? '' };
    // the product is read again after stock or a photo is added: what is being typed in the other fields must survive that
    const was = loaded.current; loaded.current = { id, f: now };
    setF(x => was.id === id ? { ...now, ...Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== was.f[k as keyof F])) } : now);
    QRCode.toDataURL(p.qrPayload, { margin: 1, width: 180, errorCorrectionLevel: 'M' }).then(setQr);
  }, [p]);

  const cat = cats.data?.find(c => c._id === f.categoryId), offered = (c: any) => !!place && !!c.places?.includes(place);
  const subs: any[] = (cat?.children ?? []).filter((c: any) => !place || !c.places?.length || c.places.includes(place) || c._id === f.subcategoryId), design = subs.find(c => c._id === f.subcategoryId);
  // a new product gets a name from its category, until one is typed
  const suggested = useRef('');
  useEffect(() => {
    if (id) return;
    const now = nameFor(f.group as Group | '', cat?.name, design?.name), was = suggested.current; suggested.current = now;
    setF(x => (!x.name || x.name === was ? { ...x, name: now } : x));
  }, [id, f.group, cat?.name, design?.name]);
  const standard = branch?.standardMaking?.[f.metal as Metal];
  const body = () => ({
    name: f.name.trim(), ...(f.shortName.trim() ? { shortName: f.shortName.trim() } : id ? { shortName: null } : {}), ...(f.group && { group: f.group }), categoryId: f.categoryId, ...(f.subcategoryId ? { subcategoryId: f.subcategoryId } : id ? { subcategoryId: null } : {}), ...(canVendor && (f.supplierId ? { supplierId: f.supplierId } : id ? { supplierId: null } : {})), metal: f.metal,
    ...(f.metal === 'GOLD' ? { karat: Number(f.karat) } : { purityPct: num(f.purity) }),
        grossMg: mg(f.gross), netMg: f.net ? mg(f.net) : mg(f.gross),
    customMaking: f.customMaking,
    ...(f.customMaking && { makingType: f.makingType, makingValue: f.makingType === 'PERCENT' ? Math.round(num(f.making) * 100) : rupeesToPaise(num(f.making)) }),
    stoneValuePaise: rupeesToPaise(num(f.stone)), ...((id || f.huidRequired) && { huidRequired: f.huidRequired }), ...(f.hsn.trim() ? { hsn: f.hsn.trim() } : id ? { hsn: '7113' } : {}), description: f.description.trim(),
  });
  const hasCategory = !!cats.data?.some(c => c._id === f.categoryId);          // an item that was sold directly on a bill has none yet
  const valid = f.name.trim().length >= 2 && hasCategory && (!!id || !!f.group) && (!f.customMaking || f.making.trim() !== '') && mg(f.gross) > 0 && (!f.net || mg(f.net) <= mg(f.gross));
  const [requestId] = useState(newId), [huidText, setHuidText] = useState('');
  const huids = f.huidRequired && f.metal !== 'DIAMOND' ? readHuids(huidText) : { list: [], bad: [], twice: [] };
  const pieces = f.openingQty === '' ? Math.max(1, huids.list.length) : Number(f.openingQty);                  // left empty: one piece, or one per HUID
  const huidsOk = !!id || (!huids.bad.length && !huids.twice.length && huids.list.length <= pieces);
  const save = useMutation({
    mutationFn: async () => {
      setErr('');
      if (id) return api(`/products/${id}`, { method: 'PATCH', body: body() });
      // one step on the server: the product, its pieces and their HUIDs. Pressed again after a lost connection it is still one product.
      return api('/products', { body: { ...body(), requestId, ...(canStock && branch && { branchId: branch._id, openingQty: pieces, ...(huids.list.length && { huids: huids.list }) }) } });
    },
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['products'] }); qc.invalidateQueries({ queryKey: ['product', id] }); if (!id) nav(`/products/${r._id}?new=1`); },
    onError: e => setErr((e as Error).message),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      return api(`/products/${id}/images`, { body: await photoForm(file) });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['product', id] }), onError: e => setErr((e as Error).message),
  });
  const removeImg = useMutation({ mutationFn: (url: string) => api(`/products/${id}/images/${url.split('/').pop()}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['product', id] }) });
  const orderImg = useMutation({ mutationFn: (images: string[]) => api(`/products/${id}/images`, { method: 'PUT', body: { images } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['product', id] }), onError: e => setErr((e as Error).message) });
  const setActive = useMutation({ mutationFn: (active: boolean) => api(`/products/${id}`, { method: 'PATCH', body: { active } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['product', id] }) });

  const dis = !canWrite;
  return (
    <div className="mx-auto max-w-4xl p-6">
      <Link to="/products" className="text-sm text-muted hover:underline">← Products</Link>
      <h1 className="mt-1 font-display text-2xl">{id ? (p?.name ?? 'Product') : 'Add product'}</h1>

      {sp.get('new') && p && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-gold bg-gold-wash p-4 text-sm">
          <span>Saved as <b>{p.sku}</b>. Print its QR tag so it can be scanned at the counter.</span><Button variant="primary" onClick={() => setTag(true)}>Print tag</Button>
        </div>)}

      {p?.soldDirectly && canVendor && <ItemSource key={p._id} product={p} onChanged={() => { for (const k of ['product', 'products']) qc.invalidateQueries({ queryKey: [k] }); }} />}

      <form className="mt-6 grid gap-5 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
        <div className="space-y-4 rounded-lg border border-line bg-paper p-4 sm:col-span-2">
          <Choice label="Metal" value={f.metal} disabled={dis} options={METALS.map(m => [m, METAL_LABEL[m]])} onChange={v => setF(x => ({ ...x, metal: v, ...(!id && { categoryId: '', subcategoryId: '' }) }))} />
          <Choice label="For whom" value={f.group} disabled={dis} options={GROUPS.map(g => [g, GROUP_LABEL[g]])} onChange={v => setF(x => ({ ...x, group: v, ...(!id && { categoryId: '', subcategoryId: '' }) }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Field label="Category"><select disabled={dis || (!id && !f.group)} className={inputCls} value={f.categoryId} onChange={e => setF(x => ({ ...x, categoryId: e.target.value, subcategoryId: '' }))}>
                <option value="">{id || f.group ? 'Choose…' : 'Choose metal and group first'}</option>
                {cats.data?.filter(offered).map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
                {cats.data?.some(c => !offered(c)) && <optgroup label={place ? 'Not ticked for this yet' : 'All'}>{cats.data.filter(c => !offered(c)).map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</optgroup>}
              </select></Field>
              {canWrite && place && <button type="button" className="mt-2 text-sm text-gold-deep underline" onClick={() => setShowNewCategory(v => !v)}>+ Add new category</button>}
              {showNewCategory && place && <div className="mt-2 rounded-lg border border-line p-3">
                <Field label="New category name" hint={`For ${METAL_LABEL[f.metal as Metal]}, ${GROUP_LABEL[f.group as Group]}. Tick more on the Categories page.`}><Input value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="e.g. Necklace" /></Field>
                <Button type="button" className="mt-2" disabled={newCategory.trim().length < 2} busy={addCategory.isPending} onClick={() => addCategory.mutate()}>Save category</Button></div>}
            </div>
            <div>
              <Field label="Subcategory / design (optional)"><select disabled={dis || !f.categoryId} className={inputCls} value={f.subcategoryId} onChange={e => set('subcategoryId', e.target.value)}>
                <option value="">None</option>{subs.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}</select></Field>
              {canWrite && hasCategory && <button type="button" className="mt-2 text-sm text-gold-deep underline" onClick={() => setShowNewSubcategory(v => !v)}>+ Add new design</button>}
              {showNewSubcategory && hasCategory && <div className="mt-2 rounded-lg border border-line p-3">
                <Field label="New design name"><Input value={newSubcategory} onChange={e => setNewSubcategory(e.target.value)} placeholder="e.g. Dulhan Payal" /></Field>
                <Button type="button" className="mt-2" disabled={newSubcategory.trim().length < 2} busy={addSubcategory.isPending} onClick={() => addSubcategory.mutate()}>Save design</Button></div>}
            </div>
          </div>
          <p className="rounded bg-canvas p-2 text-sm">{[METAL_LABEL[f.metal as Metal], f.group && GROUP_LABEL[f.group as Group], cat?.name, design?.name].filter(Boolean).join(' → ')}
            <span className="num block text-xs text-muted">{id ? `Product code ${p?.sku ?? ''}. It stays, because it is on the tag.` : f.group && cat ? `Product code ${codePrefix(f.metal as Metal, f.group as Group, cat.code ?? '…')}-…, given when it is saved` : 'The product code is given when it is saved'}</span></p>
        </div>
        <Field label="Name"><Input disabled={dis} value={f.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Gold Chain 22K" /></Field>
        <Field label="Name on the tag" hint="Short, up to about 16 letters. Leave empty to use the start of the name."><Input disabled={dis} value={f.shortName} onChange={e => set('shortName', e.target.value)} maxLength={20} /></Field>
        {canVendor && <VendorField disabled={dis} value={f.supplierId} onChange={v => set('supplierId', v)} hint="Who made or supplied it, in case of a quality problem. Sales staff do not see it." />}
        {f.metal === 'GOLD'
          ? <Field label="Karat" hint="Decides which gold rate prices this piece"><select disabled={dis} className={inputCls} value={f.karat} onChange={e => set('karat', e.target.value)}><option value="24">24K (100%)</option><option value="22">22K (91.6%)</option><option value="18">18K (75%)</option></select></Field>
          : <Field label="Purity %" hint="Shown on the tag and bill"><Input disabled={dis} inputMode="decimal" value={f.purity} onChange={e => set('purity', e.target.value)} /></Field>}
        {f.metal !== 'DIAMOND' && <div className="col-span-full space-y-3">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={dis} checked={f.huidRequired} onChange={e => setF(x => ({ ...x, huidRequired: e.target.checked }))} /><span>This item has a HUID<span className="block text-xs text-muted">Tick it to enter the HUID numbers. HUID is then compulsory on the bill: the item cannot be sold without choosing the HUID of each piece.</span></span></label>
          {f.huidRequired && (!id ? canStock && branch && <HuidText value={huidText} onChange={setHuidText} label={`HUID number${pieces === 1 ? '' : 's'} (${huids.list.length} of ${pieces})`} hint="One 6-character number per piece, separated by space, comma or new line. You can also add them later on this page." />
            : p && branch && <div className="rounded-lg border border-line p-3"><HuidPanel product={p} branchId={branch._id} canWrite={canStock} /></div>)}
        </div>}
        <Field label="Gross weight (g)"><Input disabled={dis} inputMode="decimal" value={f.gross} onChange={e => set('gross', e.target.value)} /></Field>
        <Field label="Net metal weight (g)" hint="Weight without stones. Leave empty if the same as gross." error={f.net && mg(f.net) > mg(f.gross) ? 'Net cannot be more than gross' : undefined}><Input disabled={dis} inputMode="decimal" value={f.net} onChange={e => set('net', e.target.value)} /></Field>
        <div className="space-y-3 sm:col-span-2">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={dis} checked={f.customMaking} onChange={e => setF(x => ({ ...x, customMaking: e.target.checked }))} /><span>Custom making charge<span className={`block text-xs ${standard || f.customMaking ? 'text-muted' : 'text-warn'}`}>
            {f.customMaking ? 'Only for this product.' : standard ? `Not ticked: the standard one counts. For ${METAL_LABEL[f.metal as Metal].toLowerCase()} at ${branch!.name}: ${makingInWords(standard)}.` : `No standard making charge is set for ${METAL_LABEL[f.metal as Metal].toLowerCase()} yet, so this would be billed without one. Set it under Money → Making charge, or tick this.`}</span></span></label>
          {f.customMaking && <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Making charge"><select disabled={dis} className={inputCls} value={f.makingType} onChange={e => set('makingType', e.target.value)}>
              <option value="PER_GRAM">₹ per gram of net weight</option><option value="FLAT">A fixed ₹ amount per piece</option><option value="PERCENT">% of the metal value</option></select></Field>
            <Field label={f.makingType === 'PERCENT' ? 'Making (%)' : f.makingType === 'PER_GRAM' ? 'Making (₹ per gram)' : 'Making (₹)'} hint="0 for none"><Input disabled={dis} inputMode="decimal" value={f.making} onChange={e => set('making', e.target.value)} /></Field></div>}
        </div>
        <Field label="Stone / diamond value (₹)" hint="Added to the bill as it is"><Input disabled={dis} inputMode="decimal" value={f.stone} onChange={e => set('stone', e.target.value)} placeholder="0" /></Field>
        <Field label="HSN code" hint="Leave empty for 7113 (jewellery)"><Input disabled={dis} value={f.hsn} onChange={e => set('hsn', e.target.value)} maxLength={8} /></Field>
        <Field label="Description" hint="For example size, stone weight, handmade or machine-made. Shown in the phone app."><Input disabled={dis} value={f.description} onChange={e => set('description', e.target.value)} maxLength={1000} /></Field>
        {!id && canStock && <Field label={`Opening stock at ${branch?.name ?? 'this branch'}`} hint="Left empty: 1 piece. Type 0 if none is in the shop yet." error={huids.list.length > pieces ? `${huids.list.length} HUID numbers for ${pieces} piece(s)` : undefined}><Input inputMode="numeric" value={f.openingQty} onChange={e => set('openingQty', e.target.value.replace(/\D/g, ''))} placeholder={String(pieces)} /></Field>}

        <div className="sm:col-span-2">
          {err && <p className="mb-3 text-sm text-danger" role="alert">{err}</p>}
          {canWrite && <Button type="submit" variant="primary" disabled={!valid || !huidsOk} busy={save.isPending}>{id ? 'Save changes' : 'Add product'}</Button>}
        </div>
      </form>

      {p && (
        <div className="mt-10 grid gap-8 sm:grid-cols-[200px_1fr]">
          <section>
            <h2 className="font-medium">QR tag</h2>
            {qr && <img src={qr} alt={`QR code for ${p.sku}`} className="mt-2 h-40 w-40 rounded border border-line bg-white p-1" />}
            <div className="mt-1 text-sm text-muted">{p.sku}</div>
            <Button className="mt-3" onClick={() => setTag(true)}>Print tag</Button>
          </section>
          <section>
            <h2 className="font-medium">Photos</h2>
            <div className="mt-2 flex flex-wrap gap-3">
              {p.images?.map((u: string, at: number) => (
                <div key={u} className="relative"><img src={u} alt="" className="h-24 w-24 rounded object-cover" />
                  {canWrite && <button onClick={() => removeImg.mutate(u)} aria-label="Remove photo" className="absolute right-1 top-1 rounded bg-black/70 px-1.5 text-xs text-white">✕</button>}
                  {canWrite && at > 0 ? <button onClick={() => orderImg.mutate([u])} disabled={orderImg.isPending} className="absolute inset-x-0 bottom-0 rounded-b bg-black/70 py-0.5 text-xs text-white">Make main photo</button>
                    : at === 0 && p.images.length > 1 && <span className="absolute inset-x-0 bottom-0 rounded-b bg-black/70 py-0.5 text-center text-xs text-white">Main photo</span>}</div>))}
              {canWrite && (p.images?.length ?? 0) < 8 && (
                <label className="flex h-24 w-24 cursor-pointer items-center justify-center rounded border border-dashed border-line text-center text-xs text-muted hover:border-gold">
                  {upload.isPending ? 'Uploading…' : 'Add photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) upload.mutate(file); e.target.value = ''; }} /></label>)}
            </div>
            {p.soldDirectly && !hasCategory && cats.data && <p className="mt-4 rounded border border-warn bg-gold-wash p-3 text-sm text-warn">This item was typed on a bill and has no category yet. Choose one above and save, so that it can be found in the lists.</p>}
            <h2 className="mt-6 font-medium">In stock</h2>
            <ul className="mt-2 text-sm">{(p.availability ?? []).length === 0 ? <li className="text-muted">Not in stock at any branch.</li>
              : p.availability.map((a: any) => <li key={a.branchId} className="flex justify-between border-b border-line py-1"><span>{branches?.find(b => b._id === a.branchId)?.name ?? 'Branch'}</span><span className="num">{a.qty}</span></li>)}</ul>
            {canStock && branch && <AddStock key={p._id} product={p} branch={branch} onDone={() => { for (const k of ['product', 'products', 'stock', 'moves', 'huid', 'stock-summary']) qc.invalidateQueries({ queryKey: [k] }); }} />}
            {canWrite && <button className="mt-6 text-sm text-muted underline" onClick={() => { if (window.confirm(p.active === false ? 'Make this product active again?' : 'Hide this product from billing and the catalog?')) setActive.mutate(p.active === false); }}>
              {p.active === false ? 'Make active again' : 'Deactivate this product'}</button>}
          </section>
        </div>)}
      {tag && p && <TagDialog initial={[{ productId: p._id, name: p.name, sku: p.sku, copies: 1 }]} onClose={() => setTag(false)} />}
    </div>
  );
}

/** Buttons in a row, one of them chosen. */
function Choice({ label, value, options, disabled, onChange }: { label: string; value: string; options: string[][]; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label}><div className="mb-1 text-sm font-medium">{label}</div><div className="flex flex-wrap gap-2">{options.map(([v, text]) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => value !== v && onChange(v)}
        className={`rounded border px-4 py-2 text-sm disabled:opacity-60 ${value === v ? 'border-gold bg-gold-wash font-semibold' : 'border-line bg-paper hover:border-gold'}`}>{text}</button>))}</div></div>);
}

/** More pieces of this product arrived: how many, and their HUIDs. A wrong count is corrected on the Stock page, with a reason. */
function AddStock({ product, branch, onDone }: { product: any; branch: { _id: string; name: string }; onDone: () => void }) {
  const [qty, setQty] = useState(''), [text, setText] = useState(''), [saved, setSaved] = useState(''), n = Number(qty) || 0, { list, bad, twice } = readHuids(product.huidRequired ? text : '');
  const m = useSaveOnce({ path: '/inventory/adjust', key: `/stock-add:${branch._id}:${product._id}`, body: () => ({ productId: product._id, branchId: branch._id, qty: n, type: 'ADJUST', note: 'Added on the product page', ...(list.length && { huids: list }) }),
    text: () => `${n} more piece(s) of ${product.name} at ${branch.name}`, onSuccess: () => { setSaved(n ? `${n} added.` : 'Added.'); setQty(''); setText(''); onDone(); } });
  if (m.unsure) return <div className="mt-3 rounded border border-line p-3"><UnsureEntry u={m.unsure} /></div>;
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-line p-3">
      <div className="flex items-end gap-2"><div className="flex-1"><Field label={`Add pieces at ${branch.name}`}><Input inputMode="numeric" value={qty} onChange={e => { setQty(e.target.value.replace(/\D/g, '')); setSaved(''); }} placeholder="How many" /></Field></div>
        <Button type="button" variant="primary" className="whitespace-nowrap" busy={m.isPending} disabled={n < 1 || bad.length > 0 || twice.length > 0 || list.length > n} onClick={() => m.mutate()}>Add to stock</Button></div>
      {product.huidRequired && n > 0 && <HuidText value={text} onChange={setText} label={`HUID number${n === 1 ? '' : 's'} (${list.length} of ${n})`} hint="One per new piece. You can also add them later." />}
      {list.length > n && n > 0 && <p className="text-sm text-danger">{list.length} HUID numbers for {n} piece(s)</p>}
      {m.error && <p className="text-sm text-danger" role="alert">{(m.error as Error).message}</p>}{saved && <p className="text-sm text-ok" role="status">{saved}</p>}
      <p className="text-xs text-muted">Counted fewer than shown? Correct it on the <Link to="/stock" className="underline">Stock page</Link>, with the reason.</p>
    </div>);
}
