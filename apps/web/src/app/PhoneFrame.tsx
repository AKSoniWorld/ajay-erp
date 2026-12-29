import { useEffect, useRef, type ReactNode } from 'react';
import { useSync } from '@/offline/store';
import { phone } from '@/lib/phone';
import { labelTables } from '@/lib/phoneTables';

/** The Back button of the phone closes an open window first. false = nothing was open, so the app goes one page back. */
function back() {
  const open = [...document.querySelectorAll('[role=dialog]')].pop();
  const close = open && [...open.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Close' || /^(Close|Cancel)$/.test(b.textContent?.trim() ?? ''));
  close?.click();
  return !!close;
}

/** The frame of a page inside the Android app: no header, no menu and no branch choice, because the app has them. The till is bright too, like the app. */
export function PhoneFrame({ children }: { children: ReactNode }) {
  const main = useRef<HTMLElement>(null), open = useSync(s => s.counts.pending + s.counts.unsure + s.counts.failed);
  useEffect(() => { phone?.waiting(open); }, [open]);         // the app does not let anybody sign out before these are settled
  useEffect(() => {
    document.documentElement.classList.add('in-app');
    (window as any).ajayBack = back;
    let planned = 0, title = '';
    const look = () => {
      planned = 0;
      labelTables(document);
      const now = main.current?.querySelector('h1')?.textContent?.trim() ?? '';
      if (now && now !== title) phone?.title(title = now);               // the app shows it in its own title bar
    };
    const seen = new MutationObserver(() => { planned ||= requestAnimationFrame(look); });
    seen.observe(document.body, { childList: true, subtree: true, characterData: true });
    look();
    return () => { seen.disconnect(); cancelAnimationFrame(planned); };
  }, []);
  return <div className="h-full bg-canvas text-ink"><main ref={main} className="h-full overflow-y-auto">{children}</main></div>;
}
