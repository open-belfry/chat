// EV-120 (sales.md §16; board events/ev120-paid): the tickets I bought for others. Once the order is paid,
// one link per ticket: copy, share, used or not. They stay on the event: a button while one is unused, a row
// in its menu. They come with the event's answer (me.gifts) and are never kept on the device: each is worth a ticket.
import { useEffect, useState } from 'react'
import { refreshEvent, type ApiViewer, type GiftLink, type Ticket } from '../core/events'
import type { CalEvent } from '../core/model'
import { payingOrder, setPaying } from '../core/orders'
import { Sheet } from './common'
import { CheckIcon, LinkIcon, ShareIcon } from './icons'
import { copyText } from './LinkPair'

/** My links on this event; onPaid once, when the order I just paid for them is there. */
export function useGifts(link: string, v: ApiViewer | null | undefined, onPaid: () => void): GiftLink[] {
  const gifts = Array.isArray(v?.gifts) ? v.gifts.filter((g) => Array.isArray(g?.invites)) : []
  const orders = gifts.map((g) => g.order).join()
  useEffect(() => {
    let live = true, timers: ReturnType<typeof setTimeout>[] = []
    const look = async () => {
      if (document.visibilityState !== 'visible') return
      const order = await payingOrder(link).catch(() => null)
      if (!order || !live) return
      if (orders.split(',').includes(order)) { await setPaying(link, null); if (live) onPaid(); return }
      // the payment can reach the belfry some seconds after the buyer is back
      timers.forEach(clearTimeout); timers = [5000, 20000].map((ms) => setTimeout(() => refreshEvent(link), ms))
    }
    void look()
    const back = () => void look()
    addEventListener('focus', back); document.addEventListener('visibilitychange', back)
    return () => { live = false; timers.forEach(clearTimeout); removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [link, orders]) // eslint-disable-line react-hooks/exhaustive-deps
  return gifts.flatMap((g) => g.invites)
}
const web = (u: string | null) => (u && /^https:\/\//.test(u) ? u : '')
const usedOn = (at: GiftLink['used_at']) => { const d = typeof at === 'number' ? new Date(at * 1000) : at ? new Date(at) : null; return d && !isNaN(+d) ? ' on ' + d.toLocaleDateString([], { day: 'numeric', month: 'long' }) : '' }

export function GiftSheet({ e, tks, links, paid, going, onClose }: { e: CalEvent; tks: Ticket[]; links: GiftLink[]; /** just paid */ paid: boolean; going: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState('')
  const left = links.filter((i) => !i.used).length
  const title = (i: GiftLink) => tks.find((t) => t.d === i.ticket)?.title ?? i.ticket_title ?? 'Ticket'
  const copy = async (i: GiftLink) => { await copyText(web(i.url) || i.code); setCopied(i.code); setTimeout(() => setCopied((c) => (c === i.code ? '' : c)), 2000) }
  const share = (i: GiftLink) => { void navigator.share({ title: e.title, text: `A ticket for ${e.title}`, url: web(i.url) }).catch(() => { /* closed */ }) }
  return (
    <Sheet title={paid ? 'Your order' : 'Tickets for others'} onClose={onClose}>
      {paid && <p className="gift-paid good" role="status"><CheckIcon /> <b>Paid{going ? ' · you’re going' : ''}</b></p>}
      {paid && going && <p className="hint">Your ticket is in Show my ticket on the event.</p>}
      <h3 className="gift-h">{left < links.length ? `${left} of ${links.length} links left` : links.length === 1 ? '1 link' : `${links.length} links`} to give away</h3>
      <div className="gift-list">
        {links.map((i, n) => (
          <div key={i.code} className={'ord-row gift-row' + (i.used ? ' used' : '')}>
            <span className="t"><b>Link {n + 1} · {title(i)}</b>{i.used ? <small>Used{usedOn(i.used_at)}</small> : copied === i.code ? <small className="good" role="status">Copied</small> : <small className="gift-url">{web(i.url).replace(/^https:\/\//, '') || i.code}</small>}</span>
            {!i.used && <button type="button" className="icon-btn" aria-label={`Copy ${web(i.url) ? 'link' : 'code'} ${n + 1}`} onClick={() => void copy(i)}><LinkIcon /></button>}
            {!i.used && web(i.url) && 'share' in navigator && <button type="button" className="icon-btn" aria-label={`Share link ${n + 1}`} onClick={() => share(i)}><ShareIcon /></button>}
          </div>
        ))}
      </div>
      <p className="hint">Each link works once. Whoever uses it gives a name and an e-mail and gets the ticket with nothing to pay; they see only your first name. A link nobody uses is not refunded. The links stay here and in the e-mail with your receipt.</p>
      <button type="button" className="btn" onClick={onClose}>Done</button>
    </Sheet>
  )
}
