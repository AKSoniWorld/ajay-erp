import { DEFAULT_INVOICE_TEMPLATE, TEMPLATE_LIMITS, type InvoiceTemplateConfig, type Paper } from '@ajay/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { openPdfFrom } from '@/lib/files';
import { Button } from '@/components/ui/Button';
import { Field, Input, inputCls } from '@/components/ui/Field';

const L = TEMPLATE_LIMITS;
const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="rounded-lg border border-line bg-paper p-5"><h2 className="font-medium">{title}</h2>{hint && <p className="text-sm text-muted">{hint}</p>}<div className="mt-4 space-y-4">{children}</div></section>);
const Check = ({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={checked} onChange={e => onChange(e.target.checked)} />{label}</label>);

/** Shrinks a chosen picture to a small PNG (a logo only needs to be ~300 px) so it prints sharply and stays under the size limit. */
async function logoFromFile(file: File): Promise<string> {
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error('Choose a PNG or JPEG picture');
  const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('That picture cannot be read')); i.src = URL.createObjectURL(file); });
  let max = 320;
  for (let n = 0; n < 5; n++, max = Math.round(max * 0.7)) {
    const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/png'); if (Math.floor((url.length * 3) / 4) <= L.logoBytes) return url;
  }
  throw new Error('That picture is too detailed for a logo. Try a simpler one.');
}

/** The invoice template: the owner changes the wording, logo, colours and optional columns, previews the real PDF, and saves. */
export function TemplatePage() {
  const qc = useQueryClient();
  const scopes = useQuery({ queryKey: ['tpl-scopes'], queryFn: () => api<any[]>('/invoice-templates') });
  const [scope, setScope] = useState('');
  useEffect(() => { if (!scope && scopes.data?.length) setScope(scopes.data[0].scope); }, [scopes.data, scope]);
  const cur = useQuery({ queryKey: ['tpl', scope], enabled: !!scope, queryFn: () => api<any>(`/invoice-templates/${scope}`) });
  const [t, setT] = useState<InvoiceTemplateConfig>(DEFAULT_INVOICE_TEMPLATE), [taxMode, setTaxMode] = useState<'GST' | 'NON_GST'>('GST'), [msg, setMsg] = useState('');
  useEffect(() => { if (cur.data) { setT({ ...DEFAULT_INVOICE_TEMPLATE, ...cur.data.config, columns: { ...DEFAULT_INVOICE_TEMPLATE.columns, ...cur.data.config.columns } }); setMsg(''); } }, [cur.data]);
  const set = <K extends keyof InvoiceTemplateConfig>(k: K, v: InvoiceTemplateConfig[K]) => setT(x => ({ ...x, [k]: v }));
  const col = <K extends keyof InvoiceTemplateConfig['columns']>(k: K, v: InvoiceTemplateConfig['columns'][K]) => setT(x => ({ ...x, columns: { ...x.columns, [k]: v } }));
  const refresh = () => { qc.invalidateQueries({ queryKey: ['tpl-scopes'] }); qc.invalidateQueries({ queryKey: ['tpl', scope] }); };
  const save = useMutation({ mutationFn: () => api(`/invoice-templates/${scope}`, { method: 'PUT', body: { config: t } }), onSuccess: () => { setMsg('Saved. New invoices use it from now on.'); refresh(); } });
  const reset = useMutation({ mutationFn: () => api(`/invoice-templates/${scope}`, { method: 'DELETE' }), onSuccess: () => { setMsg('Back to the standard invoice.'); refresh(); } });
  const preview = useMutation({ mutationFn: (paper: Paper) => openPdfFrom('/invoice-templates/preview', { config: t, paper, taxMode, ...(scope !== 'GLOBAL' && { branchId: scope }) }) });
  const logo = useMutation({ mutationFn: (f: File) => logoFromFile(f), onSuccess: v => set('logo', v) });
  const name = scopes.data?.find(s => s.scope === scope)?.name;
  const err = (save.error ?? reset.error ?? preview.error ?? logo.error) as Error | null;
  const src = cur.data?.source;
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <div><h1 className="font-display text-2xl">Invoice template</h1><p className="text-sm text-muted">Change how your printed invoices look and read. The parts the law needs on a tax invoice (title, GSTIN, number, date, HSN, tax lines) always stay.</p></div>
      {scopes.data && scopes.data.length > 1 && <label className="block text-sm">This template is for<select className={`${inputCls} mt-1`} value={scope} onChange={e => setScope(e.target.value)}>{scopes.data.map(s => <option key={s.scope} value={s.scope}>{s.name}{s.customised ? ' ✎' : ''}</option>)}</select></label>}
      {cur.data && <p className="text-sm text-muted">{cur.data.own ? `${name} has its own template (version ${cur.data.version}).` : src === 'GLOBAL' ? `${name} is using the shop-wide template. Saving here gives it its own.` : `${name} is using the standard invoice. Saving here creates its template.`}</p>}

      <Section title="Header" hint="Printed at the top of every invoice.">
        <Field label="Shop name" hint={`Leave empty to use the branch name`}><Input maxLength={L.shopName} value={t.shopName} onChange={e => set('shopName', e.target.value)} /></Field>
        <Field label="Tagline"><Input maxLength={L.tagline} value={t.tagline} onChange={e => set('tagline', e.target.value)} placeholder="e.g. Hallmarked gold & silver jewellery" /></Field>
        {[0, 1, 2].map(i => <Field key={i} label={i === 0 ? 'Extra lines under the address' : ''}><Input maxLength={L.headerLine} value={t.extraHeaderLines[i] ?? ''} placeholder={['e.g. Phone: 0651-1234567', 'e.g. BIS hallmarking centre', ''][i]}
          onChange={e => { const a = [...t.extraHeaderLines]; while (a.length < 3) a.push(''); a[i] = e.target.value; set('extraHeaderLines', a); }} /></Field>)}
        <Field label="Small text under the title" hint="e.g. Original for recipient"><Input maxLength={L.subtitle} value={t.subtitle} onChange={e => set('subtitle', e.target.value)} /></Field>
        <div className="flex flex-wrap items-center gap-3">
          {t.logo ? <img src={t.logo} alt="Logo" className="h-14 w-14 rounded border border-line object-contain" /> : <div className="flex h-14 w-14 items-center justify-center rounded border border-dashed border-line text-xs text-muted">No logo</div>}
          <label className="cursor-pointer rounded border border-line px-3 py-2 text-sm hover:bg-gold-wash">Choose logo<input type="file" accept="image/png,image/jpeg" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) logo.mutate(f); e.target.value = ''; }} /></label>
          {t.logo && <Button variant="ghost" onClick={() => set('logo', '')}>Remove</Button>}
          <label className="text-sm">Logo on the<select className={`${inputCls} ml-2`} value={t.logoPosition} onChange={e => set('logoPosition', e.target.value as any)}><option value="LEFT">left</option><option value="RIGHT">right</option></select></label>
        </div>
      </Section>

      <Section title="Colours and size">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Title and line colour"><input type="color" className="h-9 w-full rounded border border-line" value={t.accentColor} onChange={e => set('accentColor', e.target.value)} /></Field>
          <Field label="Table heading colour"><input type="color" className="h-9 w-full rounded border border-line" value={t.tableHeaderFill} onChange={e => set('tableHeaderFill', e.target.value)} /></Field>
          <Field label="Text size"><select className={inputCls} value={t.fontScale} onChange={e => set('fontScale', e.target.value as any)}><option value="SMALL">Small</option><option value="NORMAL">Normal</option><option value="LARGE">Large</option></select></Field>
        </div>
      </Section>

      <Section title="What the item table shows" hint="Item name, HSN and amount always show.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Check label="Karat / purity" checked={t.columns.karat} onChange={v => col('karat', v)} /><Check label="Rate per gram" checked={t.columns.ratePerGram} onChange={v => col('ratePerGram', v)} />
          <Check label="Making charge" checked={t.columns.making} onChange={v => col('making', v)} /><Check label="Quantity" checked={t.columns.qty} onChange={v => col('qty', v)} />
          <Check label="Item code under the name" checked={t.columns.sku} onChange={v => col('sku', v)} /><Check label="How making was worked out (e.g. ₹500/g)" checked={t.columns.makingNote} onChange={v => col('makingNote', v)} />
        </div>
        <Field label="Weights"><select className={inputCls} value={t.columns.weights} onChange={e => col('weights', e.target.value as any)}><option value="BOTH">Gross and net</option><option value="NET">Net only</option><option value="NONE">None</option></select></Field>
      </Section>

      <Section title="Wording at the bottom">
        <Field label="Terms and conditions" hint="Empty = no terms paragraph"><textarea className={`${inputCls} h-28`} maxLength={L.termsText} value={t.termsText} onChange={e => set('termsText', e.target.value)} /><div className="text-xs text-muted">{t.termsText.length} / {L.termsText}</div></Field>
        <Field label="Bank details (optional)" hint="Printed when filled in"><textarea className={`${inputCls} h-16`} maxLength={L.bankDetails} value={t.bankDetails} onChange={e => set('bankDetails', e.target.value)} placeholder="Bank · A/c number · IFSC" /></Field>
        <Field label="Last line"><Input maxLength={L.footerNote} value={t.footerNote} onChange={e => set('footerNote', e.target.value)} placeholder="e.g. Thank you! Visit again." /></Field>
        <div className="grid gap-4 sm:grid-cols-2"><Field label="Left signature label"><Input maxLength={L.signature} value={t.signatureLeft} onChange={e => set('signatureLeft', e.target.value)} /></Field><Field label="Right signature label"><Input maxLength={L.signature} value={t.signatureRight} onChange={e => set('signatureRight', e.target.value)} /></Field></div>
        <div className="grid gap-3 sm:grid-cols-2"><Check label="QR code" checked={t.showQr} onChange={v => set('showQr', v)} /><Check label="Amount in words" checked={t.showAmountInWords} onChange={v => set('showAmountInWords', v)} />
          <Check label="Customer ID" checked={t.showCustomerId} onChange={v => set('showCustomerId', v)} /><Check label="Page numbers" checked={t.showPageNumbers} onChange={v => set('showPageNumbers', v)} /></div>
      </Section>

      {err && <p className="text-sm text-danger" role="alert">{err.message}</p>}
      {msg && <p className="text-sm" role="status">{msg}</p>}
      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-surface py-3">
        <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>Save template</Button>
        <Button busy={preview.isPending} onClick={() => preview.mutate('A4')}>Preview A4</Button><Button onClick={() => preview.mutate('A5')}>Preview A5</Button><Button onClick={() => preview.mutate('80MM')}>Preview 80 mm</Button>
        <label className="text-sm text-muted">Show as<select className={`${inputCls} ml-2`} value={taxMode} onChange={e => setTaxMode(e.target.value as any)}><option value="GST">Tax invoice</option><option value="NON_GST">Bill of supply</option></select></label>
        {cur.data?.own && <Button variant="ghost" busy={reset.isPending} onClick={() => { if (confirm('Go back to the standard invoice? Your changes will be lost.')) reset.mutate(); }}>Reset to standard</Button>}
      </div>
    </div>);
}
