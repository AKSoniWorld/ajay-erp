import { serverRefused } from '@ajay/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { dateTimeIST } from '@/lib/format';
import { kvDel, kvGet, kvKeys, kvSet, newId } from './db';
import { useSync } from './store';
import { FINISH_TIMEOUT_MS } from './sync';

/** An entry on its way to the server. It stays on this device, with its id, until there is a clear answer. */
export interface Entry<B = any> { requestId: string; at: number; path: string; body: B; text: string; page?: string; idField?: 'opId' }

/** An earlier entry to settle. `settle` gets the saved answer, or nothing when there is none and the form can be used again. */
export interface Unsure { key: string; entry: Entry; settle: (saved?: any) => void }

export const UNSURE = 'unsure:';
/** Nobody knows whether the entry was saved. */
export class NoAnswer extends Error {
  constructor(public entry: Entry) { super('No clear answer from the server, so this may already be saved. Press the button again when the internet is back: it will not be recorded twice.'); }
}
/** Refusals that come before the server looks at the entry: signed out, not allowed, too many requests. They say nothing about an earlier try. */
const NOT_ABOUT_THE_ENTRY = [401, 403, 429];
/** The server looked at the entry and said no, so it is not saved. */
export const refusedEntry = (x: any) => serverRefused(x) && !NOT_ABOUT_THE_ENTRY.includes(x.status);

/** Sends an entry. The server records an id once, so sending it again is always safe. */
export async function sendEntry(key: string, e: Entry): Promise<any> {
  const again = await kvGet(key).catch(() => undefined);
  await kvSet(key, e).catch(() => undefined);
  const settled = () => forgetEntry(key);
  try { const r = await api(e.path, { timeoutMs: FINISH_TIMEOUT_MS, body: { ...e.body, [e.idField ?? 'requestId']: e.requestId } }); await settled(); return r; }
  catch (x: any) {
    const refused = serverRefused(x);
    if (refusedEntry(x) || (refused && !again)) await settled(); else await useSync.getState().refresh().catch(() => undefined);
    throw refused ? x : new NoAnswer(e);
  }
}
export async function forgetEntry(key: string) { await kvDel(key).catch(() => undefined); await useSync.getState().refresh().catch(() => undefined); }

/** Everything on this device that is still waiting for a clear answer. */
export const unsureEntries = async (): Promise<{ key: string; entry: Entry }[]> => Promise.all((await kvKeys(UNSURE)).map(async key => ({ key, entry: (await kvGet<Entry>(key))! }))).then(l => l.filter(x => x.entry?.path));

/** "Saved" for a new entry; for a repeat it says plainly that nothing was recorded now. */
export const savedText = (answer: any) => { const r = Array.isArray(answer) ? answer[0] : answer; return r?.savedEarlierAt || r?.replayed ? `This was already saved${r.savedEarlierAt ? ` on ${dateTimeIST(r.savedEarlierAt)}` : ''}. It was not recorded again.` : 'Saved.'; };

export const newEntry = <B>(requestId: string, path: string, body: B, text: string, idField?: 'opId'): Entry<B> => ({ requestId, at: Date.now(), path, body, text, page: globalThis.location?.pathname, ...(idField && { idField }) });

/**
 * For a window that records money, metal or stock: like useMutation, but the entry is recorded exactly once however often Save is pressed.
 * When there is no clear answer, `unsure` holds the entry, also after the window was closed or the page reloaded, and the window shows
 * <UnsureEntry> in place of the form until it is settled. So nothing else can be entered in the meantime under the same id.
 * `key` tells windows apart when the address does not already say whom the entry is for.
 */
export function useSaveOnce<T = any>(o: { path: string; key?: string; idField?: 'opId'; body: () => object; text: () => string; onSuccess?: (saved: T) => void; onError?: (e: any) => void }) {
  const key = UNSURE + (o.key ?? o.path), id = useRef(newId()), [unsure, setUnsure] = useState<Entry | null>(null), [settled, setSettled] = useState<T>();
  useEffect(() => { let on = true; kvGet<Entry>(key).then(e => { if (on && e) setUnsure(e); }).catch(() => undefined); return () => { on = false; }; }, [key]);
  const done = (r: T) => { id.current = newId(); o.onSuccess?.(r); };           // a window that stays open starts a new entry next time
  const m = useMutation({
    networkMode: 'always',                                                       // the default waits silently for a connection
    mutationFn: (): Promise<T> => sendEntry(key, newEntry(id.current, o.path, o.body(), o.text(), o.idField)),
    onSuccess: done, onError: e => (e instanceof NoAnswer ? setUnsure(e.entry) : o.onError?.(e)),
  });
  return { mutate: () => m.mutate(), isPending: m.isPending, error: m.error instanceof NoAnswer ? null : (m.error as Error | null), data: m.data ?? settled,
    unsure: unsure && { key, entry: unsure, settle: (r?: T) => { setUnsure(null); if (r === undefined) id.current = newId(); else { setSettled(r); done(r); } } } };
}
