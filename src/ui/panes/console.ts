// The panes on the belfry's own pages (belfry.<domain>), built to one file for the server: static/panes.js. The pages stay what
// they are: drawn by the server, each column a real address, everything works without this script. It only takes the columns of
// the page into the panes: they slide, are dragged shut and resized, and the menu folds.
import { Panes } from './engine.js'

const get = (k: string, s: Storage = localStorage) => { try { return s.getItem(k) } catch { return null } }
const put = (k: string, v: string, s: Storage = localStorage) => { try { s.setItem(k, v) } catch { /* private mode */ } }

const shell = document.querySelector<HTMLElement>('.shell:not(.anon)'), side = document.getElementById('side')
if (shell && side) {
  let folded = get('belfry-rail') === '1' // the same place as the chat's menu, on its own address
  const fold = document.querySelector<HTMLButtonElement>('.side .fold')
  const page = document.querySelector<HTMLElement>('.page.kcols'), list = page?.querySelector<HTMLElement>(':scope > .lcol'), column = page?.querySelector<HTMLElement>(':scope > .rcol')
  const say = () => { shell.classList.toggle('folded', folded); if (fold) { fold.hidden = false; fold.setAttribute('aria-expanded', String(!folded)); fold.setAttribute('aria-label', folded ? 'Unfold the menu' : 'Fold the menu') } }
  let panes: Panes | null = null
  fold?.addEventListener('click', () => { folded = !folded; put('belfry-rail', folded ? '1' : '0'); say(); panes?.fold(folded) })
  say()

  if (page && list) {
    const wrap = (el: HTMLElement) => { const w = document.createElement('div'); w.className = 'kpane'; w.append(el); return w }
    const width = (k: string, w: number) => { const n = Number(get('belfry-pane-w:' + k)); return n >= 300 && n <= 1000 ? n : w }
    const name = 'k:' + (list.querySelector('h1')?.textContent ?? '')
    const at = list.querySelector<HTMLElement>('.lscroll') ?? list
    const from = get('k-from', sessionStorage), place = Number(get(name, sessionStorage)) // the list as it was left
    shell.classList.add('panes-on')
    page.querySelector(':scope > .art')?.remove() // (its own styles and scripts stay)
    const A = wrap(list)
    const away = column?.querySelector<HTMLAnchorElement>('.chead a[data-shut]')?.href ?? ''
    let gone = '', ready = false
    panes = new Panes(page, {
      menu: side, folded, menuW: { wide: 232, narrow: 60 }, oneBelow: 900, bar: '.lhead, .khead, .chead', peek: 26,
      on: {
        sized: (el, w) => put('belfry-pane-w:' + (el === A ? 'k-list' : 'k-column'), String(Math.round(w || 0))),
        change: () => { if (ready && column && !gone && panes && panes.list.length < 2) gone = away },
        rest: () => { if (gone) { const to = gone; gone = ''; put('k-from', '', sessionStorage); location.href = to } }, // slid shut: the list's own address
      },
    })
    panes.go('list', () => A, { width: width('k-list', 420), min: 320, max: 720 })
    if (place) at.scrollTop = place
    if (column) {
      const B = wrap(column), size = { width: width('k-column', 560), min: 360, max: 860, key: 'column', focus: false }
      if (from === name) panes.open(B, size) // opened from this list: out from under it
      else panes.to([{ key: 'list' }, { key: 'column', size }], () => B)
      const shut = column.querySelector<HTMLAnchorElement>('.chead a[data-shut]')
      let typed = false // not lost by accident: it can't be dragged shut any more, ‹ and Esc ask
      const leave = () => { if (!typed || confirm('Leave without saving what you typed?')) panes?.close(B) }
      shut?.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || !panes) return; e.preventDefault(); leave() })
      column.addEventListener('input', () => { typed = true; column.querySelector('.chead')?.setAttribute('data-no-drag', '') })
      addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && shut && !document.querySelector('dialog[open]') && !(document.getElementById('nav-open') as HTMLInputElement | null)?.checked) leave() })
    }
    ready = true
    addEventListener('pagehide', () => { put(name, String(at.scrollTop), sessionStorage); put('k-from', name, sessionStorage) })
    // back to a page the browser kept: as it was before its column slid away
    addEventListener('pageshow', (e) => { if (e.persisted && column && panes && panes.list.length < 2) location.reload() })
  }
}
