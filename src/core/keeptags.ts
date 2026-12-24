// Saving an event or a ticket again keeps what the form doesn't know (belfry and osv, 24 Dec: the editor dropped an
// event's parent, its second link, tags written by others). No other modules, so tests run it alone.

/** Said about one save only, never carried into the next: this app's name (added when it is sent), and "mail the people
 *  going" with what changed (kept, every later edit would mail them again). */
export const ONCE = ['client', 'notify', 'changed']

/** CUR, the newest version's tags, with only what the host changed: BEFORE and AFTER are the tags the form would write
 *  for what it showed and for what it says now. A field that reads the same keeps its tags as they are, whatever they
 *  hold; a changed one is replaced where it stood.
 *  MANY: names that can stand several times (the form shows one of them: only that one is touched).
 *  TOGETHER: names that mean something only as a set (a ticket's prices). */
export function keepTags(cur: string[][], before: string[][], after: string[][], many: string[] = [], together: string[][] = []): string[][] {
  const same = (a: string[][], b: string[][]) => JSON.stringify(a) === JSON.stringify(b)
  const of = (tags: string[][], names: string[]) => tags.filter((t) => names.includes(t[0]))
  let out = cur.filter((t) => !ONCE.includes(t[0]))
  const put = (at: number, tags: string[][]) => { out = at < 0 ? [...out, ...tags] : [...out.slice(0, at), ...tags, ...out.slice(at)] }
  const sets = [...together, ...[...new Set([...before, ...after].map((t) => t[0]))].filter((n) => !together.flat().includes(n)).map((n) => [n])]
  for (const names of sets) {
    const was = of(before, names), now = of(after, names)
    if (same(was, now)) continue
    if (many.includes(names[0])) {
      for (const t of was) { const i = out.findIndex((x) => x[0] === t[0] && x[1] === t[1]); if (i >= 0 && !now.some((x) => x[1] === t[1])) { out.splice(i, 1); const n = now.shift(); if (n) put(i, [n]) } }
      for (const t of now) if (!out.some((x) => x[0] === t[0] && x[1] === t[1])) put(-1, [t])
    } else {
      const i = out.findIndex((x) => names.includes(x[0]))
      out = out.filter((x) => !names.includes(x[0])); put(i, now)
    }
  }
  return out
}
