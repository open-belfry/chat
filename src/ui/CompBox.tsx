import { useState, type ReactNode } from 'react'
import type React from 'react'

/** UI-100 (channels/composer-*): the one rounded field around what a person writes (+, the text, send, and
 *  pictures and files above the text). In use (the focus, or something in it) + and send drop under the text, with
 *  the chip between them (UI-101: CHILDREN as a function gets whether it is in use). The channel's composer
 *  (Chat.tsx) does the same inline, with the Public line (PRIV-54). */
/** A press on a button in the field (+, the chip, the microphone, send) keeps the focus in the text: on a phone the
 *  focus leaving would fold the row back to one line under the finger before the tap lands (UI-101). */
export const keepFocus = (e: React.PointerEvent) => { if ((e.target as Element).closest?.('button') && (e.currentTarget as Element).contains(document.activeElement)) e.preventDefault() }

export function CompBox({ filled, over, children }: { filled: boolean; over?: boolean; children: ReactNode | ((stacked: boolean) => ReactNode) }) {
  const [focused, setFocused] = useState(false)
  const stacked = focused || filled
  return (
    <div className={'comp-box' + (stacked ? ' stacked' : '') + (over ? ' over' : '')}
      onFocus={() => setFocused(true)} onPointerDown={keepFocus}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      {typeof children === 'function' ? children(stacked) : children}
    </div>
  )
}
