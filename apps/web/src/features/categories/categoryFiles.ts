import { type Group, groupsOf, PLACES, type Place } from '@ajay/shared';

/**
 * Many pictures at once: the name of each file says which category it is for.
 *   Churi (Ladies).jpg                      category "Churi", group Ladies
 *   Payal - Lari Payal (Ladies).jpg         subcategory "Lari Payal" of "Payal"
 *   05 Payal [PAY] - 2 Lari Payal.jpg       the same; the numbers give the place in the list, PAY is the code for product codes
 */
export interface Row { file: File; name: string; order?: number; code?: string; sub?: string; subOrder?: number; groups: Group[]; problem?: string }

const WORDS: [RegExp, Group][] = [[/^(ladies|lady|women|female)$/, 'LADIES'], [/^(gents|gent|men|male)$/, 'GENTS'], [/^(bac?h?cha|bachha|kids?|children|baby)$/, 'BACHHA'], [/^(others?|common)$/, 'OTHERS']];
const tidy = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
/** "LADIES  Chain" and "Ladies chain" are the same name. */
export const same = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
function part(s: string) {
  const code = /\s*\[([A-Za-z]{3})\]\s*/.exec(s), text = tidy(code ? s.replace(code[0], ' ') : s), m = /^(\d{1,3})[\s.)-]+(?=\S)/.exec(text);
  return { name: m ? tidy(text.slice(m[0].length)) : text, ...(m && { order: Number(m[1]) }), ...(code && { code: code[1].toUpperCase() }) } as { name: string; order?: number; code?: string };
}

export function readFile(file: File): Row {
  // a second copy is called "Churi (Ladies) (1).jpg" by Windows
  let text = tidy(file.name.replace(/\.[^.]+$/, '')).replace(/\) \(\d{1,2}\)$/, ')'), groups: Group[] = [];
  const end = /\(([^()]*)\)$/.exec(text), words = end?.[1].toLowerCase().split(/[\s,&+]+/).filter(Boolean) ?? [], found = words.map(w => WORDS.find(([re]) => re.test(w))?.[1]);
  if (end && words.length && found.every(Boolean)) { groups = [...new Set(found as Group[])]; text = tidy(text.slice(0, end.index)); }   // other words in brackets belong to the name
  const at = / [-–] /.exec(text), main = part(at ? text.slice(0, at.index) : text), sub = at ? part(text.slice(at.index + 3)) : undefined;
  const problem = !/^image\//.test(file.type) ? 'This is not a picture' : main.name.length < 2 || (sub && sub.name.length < 2) ? 'The name is too short' : undefined;
  return { file, ...main, ...(sub && { sub: sub.name, subOrder: sub.order }), groups, problem };
}

/** Categories before their subcategories, otherwise in the order of the file names. Two pictures for the same place: the first is used. */
export function readFiles(files: File[]): Row[] {
  const rows = files.map(readFile).sort((a, b) => a.file.name.localeCompare(b.file.name, 'en', { numeric: true })), seen = new Set<string>();
  for (const r of rows) {
    const keys = (r.groups.length ? r.groups : ['']).map(g => `${r.name}|${r.sub ?? ''}|${g}`.toLowerCase());
    if (!r.problem && keys.some(k => seen.has(k))) r.problem = 'Another picture is for the same place';
    if (!r.problem) keys.forEach(k => seen.add(k));
  }
  return [...rows.filter(r => !r.sub), ...rows.filter(r => r.sub)];
}

export interface Category { _id: string; name: string; order?: number; code?: string; places?: string[]; pictures?: Record<string, string>; children?: Category[] }
export const findIn = (tree: Category[], r: { name: string; sub?: string }) => { const main = tree.find(c => same(c.name, r.name)); return { main, sub: r.sub ? main?.children?.find(c => same(c.name, r.sub!)) : undefined }; };

export const inOrder = (places: Iterable<string>) => { const have = new Set(places); return PLACES.filter(p => have.has(p)); };

type Api = <T = any>(path: string, opts?: { method?: string; body?: unknown }) => Promise<T>;

/**
 * Saves the rows one after the other. What exists already is kept and only gets what it does not have yet: places, code, picture.
 * Can be started again after a lost connection: nothing is made twice.
 */
export async function saveRows(rows: Row[], o: { metal: string; replace: boolean; api: Api; form: (f: File) => Promise<FormData>; onStep: (r: Row, result: string, ok: boolean) => void; wait?: (ms: number) => Promise<void> }) {
  const tree = await o.api<Category[]>('/categories'), wait = o.wait ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  /** The server lets 300 requests a minute through; then it says 429. */
  const call: Api = async (path, opts) => { for (let n = 0; ; n++) try { return await o.api(path, opts); } catch (e: any) { if (e?.status !== 429 || n === 5) throw e; await wait(15_000); } };
  let failed = 0;
  for (const r of rows.filter(x => !x.problem)) {
    try {
      let { main, sub } = findIn(tree, r), made = false;
      const groups = r.groups.length ? r.groups : groupsOf(main?.places, o.metal), places = groups.map(g => `${o.metal}-${g}` as Place);
      if (!places.length) throw new Error('Write in the file name for whom it is, for example (Ladies)');
      const code = r.code && !main?.code && !tree.some(c => c.code === r.code) ? r.code : undefined;          // taken by another category: the ERP proposes one
      const missing = places.some(p => !main?.places?.includes(p));
      if (!main) {
        main = await call<Category>('/categories', { body: { name: r.name, places, ...(r.order !== undefined && { order: r.order }), ...(code && { code }) } }); main.children = []; tree.push(main); made = !r.sub;
      } else if (missing || code) {
        Object.assign(main, await call<Category>(`/categories/${main._id}`, { method: 'PATCH', body: { places: inOrder([...(main.places ?? []), ...places]), ...(code && { code }) } }));
      }
      if (r.sub && !sub) { sub = await call<Category>('/subcategories', { body: { name: r.sub, categoryId: main._id, places, ...(r.subOrder !== undefined && { order: r.subOrder }) } }); (main.children ??= []).push(sub); made = true; }
      const c = sub ?? main, need = o.replace ? places : places.filter(p => !c.pictures?.[p]);
      if (need.length) c.pictures = (await call<Category>(`/categories/${c._id}/image?places=${need.join(',')}`, { body: await o.form(r.file) })).pictures;
      o.onStep(r, `${made ? 'Added' : 'Was there already'}${need.length ? ', picture saved' : ', keeps its picture'}`, true);
    } catch (e: any) { failed++; o.onStep(r, e?.message ?? 'Not saved', false); }
  }
  return failed;
}
