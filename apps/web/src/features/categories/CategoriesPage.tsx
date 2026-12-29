import { GROUP_LABEL, type Group, GROUPS, METAL_LABEL, type Metal, METALS, pictureFor, type Place, PLACES } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { phone } from '@/lib/phone';
import { photoForm } from '@/lib/photo';
import { type Category, findIn, inOrder, readFiles, type Row, saveRows } from './categoryFiles';

const placeLabel = (p: string) => { const [m, g] = p.split('-') as [Metal, Group]; return `${METAL_LABEL[m]} · ${GROUP_LABEL[g]}`; };
const KEYS = ['categories', 'category-groups'];

/** Categories and subcategories (designs): where they are offered, their codes and their pictures. The phone app shows the same ones. */
export function CategoriesPage() {
  const [edit, setEdit] = useState<{ category?: Category; parent?: Category } | null>(null), [many, setMany] = useState(false), [metal, setMetal] = useState(''), [group, setGroup] = useState('');
  const list = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') });
  const wanted = PLACES.filter(p => (!metal || p.startsWith(`${metal}-`)) && (!group || p.endsWith(`-${group}`))), filtered = !!metal || !!group;
  const shown = (list.data ?? []).filter(c => !filtered || c.places?.some(p => wanted.includes(p as Place)));
  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-display text-2xl">Categories</h1>
        <div className="flex flex-wrap gap-2"><Button onClick={() => setMany(true)}>Upload many pictures</Button><Button variant="primary" onClick={() => setEdit({})}>Add category</Button></div></div>
      <p className="mt-1 text-sm text-muted">One category, such as Ring, serves gold and silver, ladies, gents and children: tick where it is offered. The phone app shows the same after its next sync.</p>
      <GroupNotice />
      <div className="mt-4 flex flex-wrap gap-3">
        <select aria-label="Metal" className={`${inputCls} !w-auto`} value={metal} onChange={e => setMetal(e.target.value)}><option value="">All metals</option>{METALS.map(m => <option key={m} value={m}>{METAL_LABEL[m]}</option>)}</select>
        <select aria-label="Group" className={`${inputCls} !w-auto`} value={group} onChange={e => setGroup(e.target.value)}><option value="">Ladies, Gents, Bachha, Others</option>{GROUPS.map(g => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select>
      </div>
      {list.error && <p className="mt-4 text-sm text-danger" role="alert">{(list.error as Error).message}</p>}
      {list.data && shown.length === 0 && <p className="mt-6 text-sm text-muted">{filtered && list.data.length ? 'No category is ticked for this yet.' : 'No categories yet.'}</p>}
      <div className="mt-4 space-y-4">
        {shown.map(c => (
          <section key={c._id} className="rounded-lg border border-line bg-paper p-4">
            <Head c={c} big onEdit={() => setEdit({ category: c })} />
            <Pictures c={c} />
            {(c.children?.length ?? 0) > 0 && <div className="mt-4 grid gap-x-6 gap-y-3 border-t border-line pt-3 sm:grid-cols-2">{c.children!.map(s => <div key={s._id}><Head c={s} onEdit={() => setEdit({ category: s, parent: c })} /><Pictures c={s} /></div>)}</div>}
            <Button variant="ghost" className="mt-2 !px-2" onClick={() => setEdit({ parent: c })}>+ Add design to {c.name}</Button>
          </section>))}
      </div>
      {edit && <CategoryForm {...edit} start={metal && group ? [`${metal}-${group}`] : []} onClose={() => setEdit(null)} />}
      {many && <ManyPictures tree={list.data ?? []} onClose={() => setMany(false)} />}
    </div>);
}

function Head({ c, big, onEdit }: { c: Category; big?: boolean; onEdit: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0"><span className={big ? 'font-display text-lg' : 'font-medium'}>{c.name}</span>{c.code && <span className="num ml-2 rounded bg-canvas px-1.5 py-0.5 text-xs text-muted">{c.code}</span>}
        {big && !c.places?.length && <div className="text-xs text-warn">Not ticked for any metal yet: the phone shows it only while it has items.</div>}</div>
      <Button onClick={onEdit} aria-label={`Edit ${c.name}`}>Edit</Button>
    </div>);
}

/** A picture for each place it is offered in. A tap chooses another one. */
function Pictures({ c }: { c: Category }) {
  return <div className="mt-2 flex flex-wrap gap-3">{c.places?.length ? inOrder(c.places).map(p => <Picture key={p} c={c} place={p} />) : <Picture c={c} />}</div>;
}
function Picture({ c, place }: { c: Category; place?: string }) {
  const qc = useQueryClient(), own = place ? c.pictures?.[place] : c.pictures?.ALL, url = pictureFor(c.pictures, place), label = place ? placeLabel(place) : 'Everywhere';
  const put = useMutation({ mutationFn: async (f: File) => api(`/categories/${c._id}/image`, { body: await photoForm(f), query: { places: place } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['categories'] }) });
  return (
    <div className="w-24">
      <label className="flex h-16 w-24 cursor-pointer items-center justify-center overflow-hidden rounded border border-line bg-canvas text-center text-xs text-muted hover:border-gold" title={own ? 'Choose another picture' : 'Add a picture'}>
        {put.isPending ? 'Uploading…' : url ? <img src={url} alt={`${c.name}, ${label}`} loading="lazy" className="h-full w-full object-cover" /> : '+ Picture'}
        <input type="file" accept="image/*" className="hidden" aria-label={`Picture of ${c.name}, ${label}`} disabled={put.isPending} onChange={e => { const f = e.target.files?.[0]; if (f) put.mutate(f); e.target.value = ''; }} />
      </label>
      <div className="mt-0.5 text-center text-[11px] leading-tight text-muted">{label}</div>
      {put.error && <p className="text-xs text-danger" role="alert">{(put.error as Error).message}</p>}
    </div>);
}

/** "Ladies Ring" and "Gents Ring" were subcategories before products had a group. */
function GroupNotice() {
  const qc = useQueryClient(), old = useQuery({ queryKey: ['category-groups'], queryFn: () => api<any[]>('/categories/groups') });
  const turn = useMutation({ mutationFn: () => api('/categories/groups', { method: 'POST' }), onSuccess: () => { for (const k of [...KEYS, 'products']) qc.invalidateQueries({ queryKey: [k] }); } });
  if (!old.data?.length) return null;
  return (
    <div className="mt-4 rounded-lg border border-gold bg-gold-wash p-4 text-sm">
      <p className="font-medium">These subcategories only say who the category is for:</p>
      <ul className="mt-1 list-disc pl-5">{old.data.map(r => <li key={r._id}>{r.name} → {r.category}, group {GROUP_LABEL[r.group as Group]} ({r.products === 1 ? '1 product' : `${r.products} products`})</li>)}</ul>
      <p className="mt-2 text-muted">Products have a group for that now. The products stay in their category and keep their codes and tags; the old subcategories disappear.</p>
      {turn.error && <p className="mt-2 text-danger" role="alert">{(turn.error as Error).message}</p>}
      <Button variant="primary" className="mt-3" busy={turn.isPending} onClick={() => turn.mutate()}>Turn them into groups</Button>
    </div>);
}

/** Rows Gold, Silver, Diamond against Ladies, Gents, Bachha, Others. */
export function PlaceTicks({ value, allowed = PLACES, onChange }: { value: string[]; allowed?: readonly string[]; onChange: (v: string[]) => void }) {
  return (
    <table className="w-full text-sm"><thead><tr><th />{GROUPS.map(g => <th key={g} className="p-1 font-normal text-muted">{GROUP_LABEL[g]}</th>)}</tr></thead>
      <tbody>{METALS.filter(m => allowed.some(p => p.startsWith(`${m}-`))).map(m => <tr key={m} className="border-t border-line"><td className="py-2">{METAL_LABEL[m]}</td>{GROUPS.map(g => { const p = `${m}-${g}`; return (
        <td key={g} className="p-1 text-center">{allowed.includes(p) && <input type="checkbox" className="h-5 w-5" aria-label={placeLabel(p)} checked={value.includes(p)} onChange={e => onChange(inOrder(e.target.checked ? [...value, p] : value.filter(x => x !== p)))} />}</td>); })}</tr>)}</tbody></table>);
}

function CategoryForm({ category, parent, start, onClose }: { category?: Category; parent?: Category; start: string[]; onClose: () => void }) {
  const qc = useQueryClient(), [name, setName] = useState(category?.name ?? ''), [places, setPlaces] = useState<string[]>(category?.places ?? (parent ? [] : start)), [code, setCode] = useState(category?.code ?? ''), [order, setOrder] = useState(category?.order === undefined ? '' : String(category.order)), [picture, setPicture] = useState<File | null>(null);
  const [made, setMade] = useState<Category | null>(null), [sure, setSure] = useState(false);     // made: saved, but its picture was not
  const refresh = () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }); }, done = () => { refresh(); onClose(); };
  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), order: Number(order) || 0, places, ...(!parent && code && { code }) }, old = category ?? made;
      const c = old ? await api<Category>(`/categories/${old._id}`, { method: 'PATCH', body }) : await api<Category>(parent ? '/subcategories' : '/categories', { body: { ...body, ...(parent && { categoryId: parent._id }) } });
      setMade(c);
      if (picture) await api(`/categories/${c._id}/image`, { body: await photoForm(picture), query: { places: places.join(',') } });
    }, onSuccess: done, onError: refresh,
  });
  const noPicture = useMutation({ mutationFn: () => api(`/categories/${category!._id}/image`, { method: 'DELETE' }), onSuccess: done });
  const hide = useMutation({ mutationFn: () => api(`/categories/${category!._id}`, { method: 'PATCH', body: { active: false } }), onSuccess: done });
  const error = (save.error ?? noPicture.error ?? hide.error) as Error | null, codeBad = !!code && !/^[A-Z]{3}$/.test(code), valid = name.trim().length >= 2 && !codeBad && (!!parent || places.length > 0);
  const hasPicture = Object.keys(category?.pictures ?? {}).length > 0;
  return (
    <Modal title={category ? `Edit ${category.name}` : parent ? `New design of ${parent.name}` : 'New category'} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (valid) save.mutate(); }}>
        <Field label="Name" hint={parent ? undefined : 'Only what it is, such as Ring. For whom it is, is ticked below.'}><Input autoFocus value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
        <fieldset><legend className="mb-1 text-sm font-medium">{parent ? 'Only for (optional)' : 'Offered in'}</legend>
          <PlaceTicks value={places} allowed={parent?.places?.length ? parent.places : PLACES} onChange={setPlaces} />
          <p className="mt-1 text-sm text-muted">{parent ? `Nothing ticked: wherever ${parent.name} is offered.` : places.length ? '' : 'Tick at least one.'}</p></fieldset>
        {!parent && <Field label="Code (3 letters)" hint="Part of the product codes: RNG in SIL-LAD-RNG-0001. Leave it empty and the ERP proposes one. It cannot be changed any more once a product has it." error={codeBad ? '3 letters' : undefined}><Input value={code} maxLength={3} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} /></Field>}
        <Field label="Position in the list" hint="1 comes before 2. The same number: by name."><Input inputMode="numeric" value={order} maxLength={3} onChange={e => setOrder(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label={hasPicture ? 'One new picture for everything ticked' : 'Picture'} hint="You can give each place its own picture in the list afterwards."><input type="file" accept="image/*" className="block w-full text-sm" onChange={e => setPicture(e.target.files?.[0] ?? null)} /></Field>
        {error && <p className="text-sm text-danger" role="alert">{error.message}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" busy={save.isPending} disabled={!valid}>Save</Button>
          {hasPicture && <Button type="button" busy={noPicture.isPending} onClick={() => noPicture.mutate()}>Remove its pictures</Button>}
          {category && (sure ? <Button type="button" variant="danger" busy={hide.isPending} onClick={() => hide.mutate()}>Yes, hide {category.name}</Button> : <Button type="button" onClick={() => setSure(true)}>Hide</Button>)}</div>
        {sure && <p className="text-sm text-muted">It disappears from the lists{(category?.children?.length ?? 0) > 0 ? ', with its designs' : ''}. Adding the same name later brings it back.</p>}
      </form>
    </Modal>);
}

function ManyPictures({ tree, onClose }: { tree: Category[]; onClose: () => void }) {
  const qc = useQueryClient(), [files, setFiles] = useState<File[]>([]), [metal, setMetal] = useState(''), [replace, setReplace] = useState(false), [result, setResult] = useState<Record<string, { text: string; ok: boolean }>>({});
  const [before] = useState(tree), rows = useMemo(() => readFiles(files), [files]), good = rows.filter(r => !r.problem), key = (r: Row) => r.file.name;
  const save = useMutation({ mutationFn: () => { setResult({}); return saveRows(rows, { metal, replace, api, form: photoForm, onStep: (r, text, ok) => setResult(x => ({ ...x, [key(r)]: { text, ok } })) }); }, onSettled: () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }); } });
  const n = Object.keys(result).length, state = (r: Row) => { const f = findIn(before, r); return (r.sub ? f.sub : f.main) ? 'Is there already' : 'New'; };
  return (
    <Modal title="Upload many pictures" onClose={() => !save.isPending && onClose()}>
      <p className="text-sm text-muted">The file name says where a picture belongs. Categories that do not exist yet are added.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm"><li><b>Ring (Gents).jpg</b>: category Ring, for gents</li><li><b>Payal - Lari Payal (Ladies).jpg</b>: design Lari Payal of Payal</li></ul>
      <Field label="Metal" hint="Gold and silver pictures are uploaded one after the other."><select className={inputCls} value={metal} disabled={save.isPending} onChange={e => { setMetal(e.target.value); setResult({}); }}><option value="">Choose…</option>{METALS.map(m => <option key={m} value={m}>{METAL_LABEL[m]}</option>)}</select></Field>
      <Field label="Pictures" hint={phone ? 'Choose all of them together: hold the first one, then tap the others.' : 'Choose all of them together: click the first, then the last with Shift held down.'}><input type="file" accept="image/*" multiple className="block w-full text-sm" disabled={save.isPending} onChange={e => { setFiles([...(e.target.files ?? [])]); setResult({}); }} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={replace} disabled={save.isPending} onChange={e => setReplace(e.target.checked)} />Replace pictures that are there already</label>
      {rows.length > 0 && <div className="max-h-64 overflow-y-auto rounded border border-line"><table className="w-full text-sm"><tbody>{rows.map(r => (
        <tr key={key(r)} className="border-b border-line last:border-0"><td className="p-2">{r.sub ? <><span className="text-muted">{r.name} › </span>{r.sub}</> : <b>{r.name}</b>}<div className="text-xs text-muted">{r.groups.map(g => GROUP_LABEL[g]).join(', ')}</div></td>
          <td className={`p-2 text-right text-xs ${r.problem || result[key(r)]?.ok === false ? 'text-danger' : 'text-muted'}`}>{r.problem ?? result[key(r)]?.text ?? state(r)}</td></tr>))}</tbody></table></div>}
      {save.error && <p className="text-sm text-danger" role="alert">{(save.error as Error).message}</p>}
      {save.isPending && <p className="text-sm" role="status">{n} of {good.length} done. Please keep this window open.</p>}
      {save.isSuccess && n > 0 && <p className={`text-sm ${save.data ? 'text-danger' : 'text-ok'}`} role="status">{save.data ? `${save.data} could not be saved. Press Save again; nothing is added twice.` : `All ${good.length} are saved.`}</p>}
      <div className="flex gap-2"><Button variant="primary" busy={save.isPending} disabled={!good.length || !metal} onClick={() => save.mutate()}>Save {good.length || ''} pictures</Button><Button disabled={save.isPending} onClick={onClose}>{save.isSuccess ? 'Close' : 'Cancel'}</Button></div>
    </Modal>);
}
