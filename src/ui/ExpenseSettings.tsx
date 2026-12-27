// Who may add expenses in a place, and its currency (docs/expenses.md §5; boards expenses/settings, -channel, -dm): rows of a channel's or
// group's settings, saved with the rest; a private conversation's own Settings screen, where a switch counts at once.
import { useMemo, useState } from 'react'
import { UNITS } from '../core/expenses'
import { offersSwitch, placePath, setExpenses, setting, type ExpPlace } from '../core/expensebook'
import { convName, isNotes, peers, type Conv } from '../core/dm'
import { group } from '../core/model'
import { plainError } from '../core/net'
import { useVersion } from '../core/store'
import { NAME } from '../config'
import { Sheet, up } from './common'
import { useCommunityName } from './community'
import { currencyName, deviceCurrency, sign } from './expensewords'
import { firstName } from './firstname'
import { CheckIcon, ChevronRightIcon, GlobeIcon } from './icons'
import { amountsLock, peopleOnly } from './readline'
import { ReadLock } from './Sealed'

const inGroup = (p: ExpPlace): p is { groupId: string } => 'groupId' in p
export interface ExpSetting { on: boolean; who: 'stewards' | 'everyone'; unit: string }
export const settingNow = (p: ExpPlace): ExpSetting => { const s = setting(p); return { on: !!s?.on, who: s?.on ? s.who : 'stewards', unit: s?.unit ?? deviceCurrency() } }
export const sameSetting = (a: ExpSetting, b: ExpSetting) => a.on === b.on && (!a.on || (a.who === b.who && a.unit === b.unit))
export const saveSetting = (p: ExpPlace, s: ExpSetting) => setExpenses(p, s.on ? s.who : 'off', s.unit)

/** Who can read the amounts (EXP-34, UI-89's words), with the lock of the bar (readline.ts). Only a private place hides them from the rest
 *  of the belfry: a closed one is every member's to read (peopleOnly). */
function Readers({ place }: { place: ExpPlace }) {
  const community = useCommunityName(NAME)
  const g = inGroup(place) ? group(place.groupId) : undefined, l = inGroup(place) ? [] : peers(place.conv)
  if (inGroup(place) && !peopleOnly(g)) return <p className="hint exp-readers"><GlobeIcon />{`Every member of ${community} can read these amounts.`}</p>
  const kind = amountsLock(place)
  const said = kind === 'agent' ? 'Your belfry can read these amounts.' : kind === 'unknown' ? 'Not known yet if your belfry can read these amounts. This device finds out once it reaches the belfry.'
    : g ? `Only the people in ${g.name} can read these amounts.` : l.length === 1 ? `Only you and ${firstName(l[0], true)} can read these amounts.` : `Only the ${l.length + 1} people here can read these amounts.`
  return <p className="hint exp-readers" data-lock={kind}><ReadLock kind={kind} size={16} />{said}</p>
}
export function ExpenseSettingRows({ place, value, onChange }: { place: ExpPlace; value: ExpSetting; onChange: (s: ExpSetting) => void }) {
  const [picking, setPicking] = useState(false)
  if (!offersSwitch(place)) return null
  return (
    <div className="field exp-settings"><span className="sec-title">Expenses</span>
      <label className="switch-row"><span><b>Expenses</b></span><input type="checkbox" role="switch" aria-label="Expenses" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} /></label>
      {value.on && <>
        <button type="button" className="exp-cur" onClick={() => setPicking(true)}><span className="k">Currency</span><span>{value.unit.toUpperCase()}{sign(value.unit) !== value.unit.toUpperCase() ? ` · ${sign(value.unit)}` : ''}</span><ChevronRightIcon /></button>
        <Readers place={place} />
        {inGroup(place) && <><span className="sec-title">Who can add expenses</span>
          <div className="act-group vis-rows" role="radiogroup" aria-label="Who can add expenses">{([['stewards', 'Stewards'], ['everyone', 'Everyone']] as const).map(([k, w]) => (
            <button key={k} type="button" role="radio" aria-checked={value.who === k} className={'act vis-row' + (value.who === k ? ' on' : '')} onClick={() => onChange({ ...value, who: k })}><span className="t"><b>{w}</b></span>{value.who === k && <CheckIcon />}</button>))}</div>
          <p className="hint">Whoever can add can also change and remove any record. Every change stays in its history.</p></>}
      </>}
      {picking && <CurrencySheet value={value.unit} onClose={() => setPicking(false)} onPick={(unit) => { onChange({ ...value, unit }); setPicking(false) }} />}
    </div>
  )
}
function CurrencySheet({ value, onPick, onClose }: { value: string; onPick: (u: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const l = useMemo(() => { const first = [...new Set([value, deviceCurrency(), 'eur', 'usd', 'gbp', 'chf'])]; return [...first, ...Object.keys(UNITS).filter((u) => !first.includes(u)).sort()].map((u) => ({ u, n: currencyName(u) })) }, [value])
  const s = q.trim().toLowerCase(), shown = l.filter((x) => !s || x.u.includes(s) || x.n.toLowerCase().includes(s))
  return (
    <Sheet title="Currency" onClose={onClose}>
      <input className="input" type="search" aria-label="Search currencies" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="act-group exp-curs" role="radiogroup" aria-label="Currency">{shown.map(({ u, n }) => <button key={u} type="button" role="radio" aria-checked={u === value} className="act" onClick={() => onPick(u)}><span>{n}<small>{u.toUpperCase()}{sign(u) !== u.toUpperCase() ? ` · ${sign(u)}` : ''}</small></span>{u === value && <CheckIcon />}</button>)}</div>
      {!shown.length && <p className="hint">No currency by that name.</p>}
      <p className="hint">Records already here keep the currency they were made in.</p>
    </Sheet>
  )
}
/** #/dm/<conv>/settings: a private conversation's (only this one thing so far). A switch there counts at once. */
export function ConvSettingsScreen({ conv }: { conv: Conv }) {
  useVersion()
  const place = { conv }, [err, setErr] = useState('')
  const n = peers(conv).length, ok = conv.startsWith('n:') && !isNotes(conv) && offersSwitch(place)
  const [v, setV] = useState<ExpSetting | null>(null), shown = v ?? { ...settingNow(place), who: 'everyone' as const }
  const change = async (s: ExpSetting) => { setErr(''); setV(s); try { await saveSetting(place, { ...s, who: 'everyone' }) } catch (e) { setErr(plainError(e)) } finally { setV(null) } }
  return (
    <div className="screen"><div className="topbar"><button className="icon-btn" aria-label="Back" onClick={() => up(placePath(place))}>‹</button><h1>Settings<small>{convName(conv)}</small></h1></div>
      <div className="scroll pad">{!ok ? <div className="empty">Nothing to set here.</div> : <>
        <ExpenseSettingRows place={place} value={shown} onChange={(s) => void change(s)} />
        <p className="hint">{n === 1 ? 'Either of you can turn it on or off, for both of you. Both of you can add expenses.' : 'Any of you can turn it on or off, for everyone here. All of you can add expenses.'}</p>
        {err && <p className="error" role="alert">{err}</p>}</>}</div></div>
  )
}
