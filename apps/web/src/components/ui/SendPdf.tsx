import { useMutation } from '@tanstack/react-query';
import { whatsappLink } from '@ajay/shared';
import { apiBlob } from '@/lib/api';
import { downloadFile } from '@/lib/files';
import { giveToPhone, phone } from '@/lib/phone';
import { Button } from './Button';

/**
 * Sends a slip to the customer. Phones and most new browsers can hand the PDF itself to WhatsApp, SMS or e-mail. Where that is not possible
 * the PDF is downloaded and WhatsApp opens with a message ready, so the file only has to be attached.
 */
export function SendPdf({ path, filename, text, mobile, label = 'Send to customer' }: { path: string; filename: string; text: string; mobile?: string; label?: string }) {
  const m = useMutation({ mutationFn: async () => {
    if (phone) { await giveToPhone(await apiBlob(path), filename, 'share', text); return ''; }
    const nav: any = navigator, sharable = (f: File) => !!nav.canShare?.({ files: [f] });
    if (sharable(new File([''], filename, { type: 'application/pdf' }))) {
      const file = new File([await apiBlob(path)], filename, { type: 'application/pdf' });
      try { await nav.share({ files: [file], title: filename, text }); return ''; }
      catch (e: any) { if (e?.name === 'AbortError') return ''; }              // the person closed the list; anything else: the other way
    }
    await downloadFile(path, filename);
    const link = whatsappLink(mobile, text);
    if (!link) return `${filename} is downloaded. No valid mobile number is saved, so WhatsApp was not opened.`;
    window.open(link, '_blank', 'noopener');
    return `${filename} is downloaded. Attach it in WhatsApp.`;
  } });
  return <span className="inline-block"><Button type="button" busy={m.isPending} onClick={() => m.mutate()}>{label}</Button>
    {m.data && <span className="mt-1 block text-xs text-muted" role="status">{m.data}</span>}{m.error && <span className="mt-1 block text-xs text-danger" role="alert">{(m.error as Error).message}</span>}</span>;
}
