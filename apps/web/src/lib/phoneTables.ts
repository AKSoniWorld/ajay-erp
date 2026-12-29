/**
 * Tables on a phone: each row becomes a small card (see .in-app in index.css). For that every cell needs the heading of its column,
 * which is read here from the table itself, so the pages do not have to know about it.
 */
export function labelTables(root: ParentNode) {
  root.querySelectorAll('table').forEach(table => {
    const heads = [...(table.tHead?.rows ?? [])].pop(), first = heads ?? table.rows[0], labels: string[] = [];
    if (!first) return;
    for (const h of first.cells) for (let i = 0; i < h.colSpan; i++) labels.push(heads ? (h.textContent ?? '').trim() : '');
    set(table, 'cards', labels.length > 3); set(table, 'plain', !heads);                                      // three columns fit on a phone
    for (const part of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]) for (const row of part.rows) {
      let at = 0, titled = false;
      for (const cell of row.cells) {
        const wide = cell.colSpan > 1, tick = at === 0 && !wide && !cell.textContent?.trim() && !!cell.querySelector('input'), title: boolean = !wide && !tick && !titled;
        put(cell, 'data-label', wide ? '' : labels[at] ?? ''); put(cell, 'data-wide', wide ? 'yes' : ''); put(cell, 'data-tick', tick ? 'yes' : ''); put(cell, 'data-title', title ? 'yes' : '');
        titled ||= title; at += cell.colSpan;
      }
    }
  });
}
/** Only real changes are written: each one would wake the observer again. */
const set = (table: HTMLElement, name: string, on: boolean) => { if (table.classList.contains(name) !== on) table.classList.toggle(name, on); };
function put(cell: HTMLElement, name: string, value: string) {
  if (value ? cell.getAttribute(name) !== value : cell.hasAttribute(name)) { if (value) cell.setAttribute(name, value); else cell.removeAttribute(name); }
}
