// Picking people (UI-79, UI-84; Xavier, 2026-11-12: "just select / unselect people by tapping on their avatar and add an extra + to
// add someone"): faces to tap, the picked ones ticked, then a +. One component for a meeting's people and an expense's payers and
// shares. What the + does is its owner's: a meeting adds anybody (Meeting.tsx), an expense only finds somebody of the place (FindPerson).
import { useState, type ReactNode } from 'react'
import { displayName } from '../core/model'
import { Avatar } from './common'

/** SLOT: what stands under a face (a share, a stepper, a field). ONE: a tap picks that face alone. */
export function Faces({ label, faces, picked, onTap, onAdd, addLabel = 'Find someone', addWord = 'Add', name = (k) => displayName(k), slot, one = false, className = '', children }: {
  label: string; faces: string[]; picked: string[]; onTap: (k: string) => void; onAdd?: () => void; addLabel?: string; addWord?: string
  name?: (k: string) => string; slot?: (k: string) => ReactNode; one?: boolean; className?: string; children?: ReactNode
}) {
  return (
    <div className={'meet-faces' + (className ? ' ' + className : '')} role={one ? 'radiogroup' : 'group'} aria-label={label}>
      {faces.map((k) => {
        const on = picked.includes(k)
        const face = (
          <button type="button" key={k} className={'meet-face' + (on ? ' on' : '')} {...(one ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on })} onClick={() => onTap(k)} aria-label={name(k)}>
            <span className="ring"><Avatar pubkey={k} size={44} />{on && <b className="tick" aria-hidden="true">✓</b>}</span><small>{name(k)}</small>
          </button>
        )
        return slot ? <div key={k} className="meet-face-box">{face}{slot(k)}</div> : face
      })}
      {children}
      {onAdd && (
        <button type="button" className="meet-face add" onClick={onAdd} aria-label={addLabel}>
          <span className="ring"><span className="meet-plus" aria-hidden="true">+</span></span><small>{addWord}</small>
        </button>
      )}
    </div>
  )
}

/** The people a typed name matches, to tap. */
export function Matches({ label, people, onPick, name = (k) => displayName(k) }: { label?: string; people: string[]; onPick: (k: string) => void; name?: (k: string) => string }) {
  if (!people.length) return null
  return (
    <div className="meet-matches">
      {label && <span className="hint">{label}</span>}
      {people.map((k) => (
        <button type="button" key={k} className="meet-person" onClick={() => onPick(k)}><Avatar pubkey={k} size={24} /><span>{name(k)}</span></button>
      ))}
    </div>
  )
}

/** The + where nobody new can be added (EXP-22): somebody of this place who isn't among the faces. */
export function FindPerson({ find, onPick, onClose }: { find: (q: string) => string[]; onPick: (k: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const l = find(q)
  return (
    <div className="meet-add-step">
      <div className="row">
        <input className="input" autoFocus placeholder="Name" value={q} maxLength={100} aria-label="Find somebody of this place" onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (l.length === 1) onPick(l[0]) } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }} />
        <button type="button" className="btn small ghost" onClick={onClose} aria-label="Cancel">✕</button>
      </div>
      <Matches people={l} onPick={onPick} />
      {q.trim() && !l.length && <p className="hint">Nobody by that name is in this place.</p>}
    </div>
  )
}
