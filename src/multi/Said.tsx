// One message of a town, in Town of all communities: as in that community's own town square (Xavier, 28 Dec): the whole message, its
// pictures, its reactions with one tap to add one, how many replies; who said it, and under the name where: "Community · #channel".
// All of it is data its community's page told (wire.ts Said): texts are texts, an address opens in that page.
import type { ReactNode } from 'react'
import { ChevronRightIcon, SmilePlusIcon } from '../ui/icons'
import type { Mixed } from './places'

const LINK = /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g
const HASH = /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_][\p{L}\p{N}_-]{0,48})/gu
/** Links open outside; a #hashtag its community has a channel for opens that channel. */
function words(text: string, tags: Record<string, string>, to: (route: string) => void): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, n = 0
  const plain = (t: string) => {
    let at = 0
    for (const m of t.matchAll(HASH)) {
      const route = Object.hasOwn(tags, m[2].toLowerCase()) ? tags[m[2].toLowerCase()] : ''
      if (!route) continue
      const i = m.index! + m[1].length
      out.push(t.slice(at, i), <button key={'h' + n++} type="button" className="hashtag" onClick={() => to(route)}>#{m[2]}</button>)
      at = i + 1 + m[2].length
    }
    out.push(t.slice(at))
  }
  for (const m of text.matchAll(LINK)) {
    plain(text.slice(last, m.index))
    out.push(<a key={'l' + n++} className="ln bare" href={m[0]} title={m[0]} target="_blank" rel="noreferrer noopener">{m[0].replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^([^/?#]+)\/$/, '$1')}</a>)
    last = m.index! + m[0].length
  }
  plain(text.slice(last))
  return out
}

export function SaidRow({ r, face, small, when, on, open, react, pick }: { r: Mixed; face: ReactNode; /** the faces of those who replied */ small: ReactNode; when: string; on: boolean; open: (to?: string) => void; react: (emoji: string) => void; pick: (at: DOMRect) => void }) {
  const s = r.said!, rx = s.rx ?? []
  return (
    <article className={'feed-item mu-post' + (on ? ' sel' : '')} data-said={r.id} data-of={r.of.domain} data-ch={s.ch}>
      <div className="msg first opens" tabIndex={0} aria-label={`${s.by}, ${r.of.name}, ${s.where}`}
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button') && !getSelection()?.toString().trim()) open() }}
        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); open() } }}>
        <span className="lr-face">{face}</span>
        <div className="body">
          <div className="who"><span className="who-name">{s.by}</span><time>{when}</time></div>
          <small className="mu-where">{r.of.name} · {s.where}</small>
          {s.text && <div className="text">{words(s.text, s.tags ?? {}, open)}</div>}
          {s.more && <button type="button" className="fold-more" onClick={() => open()}>Show more</button>}
          {!!s.pics?.length && <button type="button" className={'mu-pics' + (s.pics.length > 1 ? ' many' : '')} aria-label={s.pics.length === 1 ? 'Picture' : `${s.pics.length} pictures`} onClick={() => open()}>{s.pics.map((p) => <img key={p.u} src={p.u} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => e.currentTarget.classList.add('gone')} style={{ aspectRatio: String(p.r ?? 4 / 3) }} />)}</button>}
          {s.files && <span className="mu-files">{s.files}</span>}
          {(rx.length > 0 || !s.still) && <div className="reactions">
            {rx.map((x) => <button key={x.e} type="button" className={x.mine ? 'on' : ''} aria-pressed={!!x.mine} title={x.who} aria-label={`${x.e} ${x.n}${x.who ? ': ' + x.who : ''}`} disabled={s.still} onClick={() => react(x.e)}><span>{x.e}</span> {x.n}</button>)}
            {!s.still && <button type="button" className="react-add" aria-label="Add a reaction" title="Add a reaction" onClick={(e) => pick(e.currentTarget.getBoundingClientRect())}><SmilePlusIcon /></button>}
          </div>}
          {s.replies && <button type="button" className="thread-line" onClick={() => open()}><span className="faces">{small}</span><span className="n">{s.replies.n} {s.replies.n === 1 ? 'reply' : 'replies'}</span>{s.replies.line && <span className="last">{s.replies.line}</span>}<span className="caret" aria-hidden="true"><ChevronRightIcon /></span></button>}
        </div>
      </div>
    </article>
  )
}
