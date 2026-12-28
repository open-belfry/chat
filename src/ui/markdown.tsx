import { noKeys, noSecrets } from '../core/nokeys'
import { keyed } from './KeyName'
import { tagged } from './HashWord'
import { Fragment, type ReactNode } from 'react'

// A small Markdown subset for descriptions, rendered as React elements (never as HTML, so a
// description can't inject markup): paragraphs, line breaks, # headings, - / * / 1. lists,
// > quotes, **bold**, *italic* / _italic_, `code`, ~~strike~~, [text](https://…) and bare links.
// CH-93 (notes): also tables, task lists (- [ ] / - [x], read only), ###### headings, --- rules and
// ![pictures](…), shown only where the caller says how (plain.image: a note's own files).

const SAFE_URL = /^(https?:\/\/|mailto:)/i

/** How plain text inside the Markdown is shown: as is, or with #topics and @mentions. */
type Plain = ((text: string, key: string) => ReactNode[]) & { link?: (url: string, key: string) => ReactNode | null; image?: (url: string, alt: string, key: string) => ReactNode | null }
const asIs: Plain = (t) => [t]

/** A bare http(s) link in text: ends before spaces, < > ( ), and never on a final . , ; : ! ? ' "
 *  (the end of a sentence). "@" and "_" are part of it. A host without scheme isn't a link. */
export const URL_RE = /https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g

/** UI-98 (owner, 21 Dec): a bare address shows without https://, http:// and www. (the site's name first), on one
 *  line, cut at its end with "…" (CSS a.ln.bare); its href and the message's copy keep it whole; a key in it is never shown (UI-30: "…"), not in its title either. */
export const shortUrl = (url: string) => noKeys(url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^([^/?#]+)\/$/, '$1'))
const Bare = ({ url }: { url: string }) => <a className="ln bare" href={url} title={noKeys(url)} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>{shortUrl(url)}</a>

/** Plain text with every http(s) link clickable (no other Markdown): to-do titles, comments, cards.
 *  A link's click doesn't reach a clickable row around it. */
export function Linkify({ text }: { text: string }) {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) out.push(...keyed(text.slice(last, m.index), 'l' + n))
    out.push(<Bare key={n++} url={m[0]} />)
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(...keyed(text.slice(last), 'l' + n))
  return <>{out}</>
}

const INLINE_RE = /(\*\*([^*]+)\*\*|(?<![\p{L}\p{N}_])__([^_]+)__(?![\p{L}\p{N}_])|`([^`]+)`|~~([^~]+)~~|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*)\*|(?<![\p{L}\p{N}_/])_([^_\s][^_]*)_(?![\p{L}\p{N}_])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|!\[([^\]\n]*)\]\(([^)\s]+)\))/gu

function inline(text: string, key: string, plain0: Plain = asIs, inLink = false): ReactNode[] {
  // the caller's names and topics first, then a key left as a word: a name or "…" (KeyName.tsx), then #hashtags as links (HashWord.tsx)
  const plain: Plain = Object.assign((t: string, k: string) => plain0(t, k).flatMap((x, i) => (typeof x === 'string' ? keyed(x, `${k}-${i}`, inLink) : [x])).flatMap((x, i) => (typeof x === 'string' && !inLink ? tagged(x, `${k}-g${i}`) : [x])), { link: plain0.link, image: plain0.image })
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of text.matchAll(INLINE_RE)) {
    const idx = m.index!
    if (idx > last) out.push(...plain(text.slice(last, idx), `${key}-t${i}`))
    const k = `${key}-${i++}`
    if (m[2] ?? m[3]) out.push(<strong key={k}>{inline(m[2] ?? m[3], k, plain0, inLink)}</strong>)
    else if (m[4]) out.push(<code key={k}>{noSecrets(m[4])}</code>)
    else if (m[5]) out.push(<s key={k}>{inline(m[5], k, plain0, inLink)}</s>)
    else if (m[6] && m[7]) {
      out.push(SAFE_URL.test(m[7])
        ? <a key={k} href={m[7]} target="_blank" rel="noreferrer noopener">{inline(m[6], k, asIs, true)}</a>
        : <Fragment key={k}>{keyed(m[0], k)}</Fragment>)
    } else if (m[8] ?? m[9]) out.push(<em key={k}>{inline(m[8] ?? m[9], k, plain0, inLink)}</em>)
    else if (m[10] && plain.link?.(m[10], k)) out.push(plain.link(m[10], k))
    else if (m[10]) out.push(<Bare key={k} url={m[10]} />)
    else if (m[12] !== undefined) { // a picture: only where the caller shows it, else its words (a link when it is one)
      const pic = plain.image?.(m[12], m[11] ?? '', k)
      out.push(pic ?? (SAFE_URL.test(m[12]) ? <a key={k} href={m[12]} target="_blank" rel="noreferrer noopener">{m[11] || shortUrl(m[12])}</a> : m[11] ?? ''))
    }
    last = idx + m[0].length
  }
  if (last < text.length) out.push(...plain(text.slice(last), `${key}-tz`))
  return out
}

function lines(block: string[], key: string, plain: Plain = asIs): ReactNode[] {
  return block.flatMap((l, i) => (i ? [<br key={`${key}-br${i}`} />, ...inline(l, `${key}-${i}`, plain)] : inline(l, `${key}-${i}`, plain)))
}

const HR = /^ {0,3}([-*_])( *\1){2,} *$/
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/
const TASK = /^\[([ xX])\]\s+(.*)$/
/** A table row's cells (outer pipes dropped, \| kept as a pipe). */
const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))

export function Markdown({ text, className, style, plain = asIs }: { text: string; className?: string; style?: React.CSSProperties; plain?: Plain }) {
  const blocks: ReactNode[] = []
  const src = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  let n = 0
  while (i < src.length) {
    const line = src[i]
    const key = `b${n++}`
    if (!line.trim()) { i++; continue }
    if (/^```/.test(line)) {
      const code: string[] = []
      i++
      while (i < src.length && !/^```/.test(src[i])) code.push(src[i++])
      i++
      blocks.push(<pre key={key}><code>{noSecrets(code.join('\n'))}</code></pre>)
      continue
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (h) {
      blocks.push(<div key={key} className={'md-h md-h' + Math.min(h[1].length, 3) + (h[1].length > 3 ? ' md-h' + h[1].length : '')} role="heading" aria-level={h[1].length + 1}>{inline(h[2], key, plain)}</div>)
      i++
      continue
    }
    if (HR.test(line)) { blocks.push(<hr key={key} />); i++; continue }
    // a table: a row of cells, then a line of dashes (GFM)
    if (line.includes('|') && i + 1 < src.length && TABLE_SEP.test(src[i + 1])) {
      const head = cells(line)
      const align = cells(src[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : undefined))
      i += 2
      const rows: string[][] = []
      while (i < src.length && src[i].trim() && src[i].includes('|')) rows.push(cells(src[i++]))
      blocks.push(<div key={key} className="md-table"><table>
        <thead><tr>{head.map((c, j) => <th key={j} style={align[j] ? { textAlign: align[j] } : undefined}>{inline(c, `${key}-h${j}`, plain)}</th>)}</tr></thead>
        <tbody>{rows.map((r, ri) => <tr key={ri}>{head.map((_, j) => <td key={j} style={align[j] ? { textAlign: align[j] } : undefined}>{inline(r[j] ?? '', `${key}-${ri}-${j}`, plain)}</td>)}</tr>)}</tbody>
      </table></div>)
      continue
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items: string[] = []
      while (i < src.length && /^\s*([-*+]|\d+[.)])\s+/.test(src[i]) && !HR.test(src[i])) items.push(src[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ''))
      const tasks = !ordered && items.every((t) => TASK.test(t))
      const lis = items.map((t, j) => {
        const tk = tasks ? TASK.exec(t) : null
        return tk
          ? <li key={`${key}-${j}`} className={'md-task' + (tk[1] !== ' ' ? ' done' : '')}><span className="box" role="img" aria-label={tk[1] !== ' ' ? 'done' : 'not done'} />{inline(tk[2], `${key}-${j}`, plain)}</li>
          : <li key={`${key}-${j}`}>{inline(t, `${key}-${j}`, plain)}</li>
      })
      blocks.push(ordered ? <ol key={key}>{lis}</ol> : <ul key={key} className={tasks ? 'md-tasks' : undefined}>{lis}</ul>)
      continue
    }
    if (/^>\s?/.test(line)) {
      const q: string[] = []
      while (i < src.length && /^>\s?/.test(src[i])) q.push(src[i++].replace(/^>\s?/, ''))
      blocks.push(<blockquote key={key}>{lines(q, key, plain)}</blockquote>)
      continue
    }
    const p: string[] = []
    while (i < src.length && src[i].trim() && !/^(#{1,6}\s|>\s?|\s*([-*+]|\d+[.)])\s+|```)/.test(src[i]) && !HR.test(src[i]) && !(src[i].includes('|') && i + 1 < src.length && TABLE_SEP.test(src[i + 1]))) p.push(src[i++])
    // a picture alone on its line: a figure (its words under it, unless they are only a file's name)
    const fig = p.length === 1 && plain.image ? /^!\[([^\]\n]*)\]\(([^)\s]+)\)$/.exec(p[0].trim()) : null
    const pic = fig ? plain.image!(fig[2], fig[1], key + '-f') : null
    if (fig && pic) blocks.push(<figure key={key}>{pic}{fig[1] && !/\.[a-z0-9]{2,5}$/i.test(fig[1]) && <figcaption>{fig[1]}</figcaption>}</figure>)
    else blocks.push(<p key={key}>{lines(p, key, plain)}</p>)
  }
  return <div className={'md' + (className ? ' ' + className : '')} style={style}>{blocks}</div>
}
