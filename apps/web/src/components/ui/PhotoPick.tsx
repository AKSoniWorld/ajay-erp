import { useMutation } from '@tanstack/react-query';
import { uploadPhoto } from '@/lib/photo';

/** Photos of one thing (a pledged item, a piece on a bill): small pictures, each with a remove button, and "Add photo", which offers the camera on a phone. */
export function PhotoPick({ photos, onChange, max = 5, label = 'Add photo', offline }: { photos: string[]; onChange: (p: string[]) => void; max?: number; label?: string; offline?: boolean }) {
  const add = useMutation({ mutationFn: async (files: File[]) => { const out: string[] = []; for (const f of files) out.push(await uploadPhoto(f)); return out; }, onSuccess: urls => onChange([...photos, ...urls].slice(0, max)) });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {photos.map(u => (
          <div key={u} className="relative"><img src={u} alt="" className="h-16 w-16 rounded border border-line object-cover" />
            <button type="button" aria-label="Remove photo" onClick={() => onChange(photos.filter(x => x !== u))} className="absolute right-0.5 top-0.5 rounded bg-black/70 px-1.5 text-xs text-white">✕</button></div>))}
        {photos.length < max && !offline && (
          <label className="inline-flex cursor-pointer items-center rounded border border-dashed border-line px-3 py-2 text-xs text-muted hover:border-gold">
            {add.isPending ? 'Uploading…' : label}
            <input type="file" accept="image/*" multiple={max > 1} disabled={add.isPending} aria-label={label} className="hidden" onChange={e => { const f = [...(e.target.files ?? [])].slice(0, max - photos.length); if (f.length) add.mutate(f); e.target.value = ''; }} /></label>)}
      </div>
      {offline && photos.length === 0 && <p className="text-xs text-muted">Photos can be added while connected.</p>}
      {add.error && <p className="mt-1 text-xs text-danger" role="alert">{(add.error as Error).message}</p>}
    </div>);
}
