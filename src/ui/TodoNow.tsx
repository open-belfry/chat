// How a to-do stands now, wherever a feed shows it (CH-136, Xavier 25 Dec: "The preview should show the current status (who is on it if any,
// is it started, paused, done?)"): "Ana is on it · started", "· paused", "· not started", "Done · Ana", "Nobody on it yet".
import { doneBy, isWorking, type Task } from '../core/model'
import { me } from '../core/sync'
import { Avatar } from './common'
import { firstName } from './firstname'

const name = (pk: string) => (pk === me() ? 'You' : firstName(pk))
export function todoNow(t: Task): { state: 'open' | 'on' | 'done'; who?: string; words: string } {
  if (t.everybody) { const n = t.marks?.size ?? 0; return { state: t.done ? 'done' : isWorking(t) ? 'on' : 'open', words: t.done ? 'Done · everybody' : 'For everybody' + (n ? ` · done by ${n}` : '') } }
  if (t.done) { const who = doneBy(t)?.who ?? t.assignee; return { state: 'done', who, words: 'Done' + (who ? ' · ' + name(who) : '') } }
  const who = t.assignee
  if (!who) return { state: 'open', words: 'Nobody on it yet' }
  const last = [...t.history].reverse().find((h) => h.who === who && ['working', 'idle', 'undone'].includes(h.what))?.what, on = isWorking(t)
  // (a start whose heartbeats stopped long ago: neither started nor paused is known)
  return { state: on ? 'on' : 'open', who, words: `${name(who)} ${who === me() ? 'are' : 'is'} on it` + (on ? ' · started' : last === 'idle' ? ' · paused' : last === 'working' ? '' : ' · not started') }
}
export function TodoNow({ t }: { t: Task }) {
  const n = todoNow(t)
  return <span className={'todo-now ' + n.state}>{n.who && <Avatar pubkey={n.who} size={16} />}{n.words}</span>
}
