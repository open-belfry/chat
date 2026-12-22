import { useState, type ReactNode } from 'react'

/** UI-100 (channels/composer-*): the one rounded field around what a person writes (+, the text, send, and
 *  pictures and files above the text). In use (the focus, or something in it) + and send drop under the text.
 *  The channel's composer (Chat.tsx) does the same inline, with the Public line (PRIV-54). */
export function CompBox({ filled, children }: { filled: boolean; children: ReactNode }) {
  const [focused, setFocused] = useState(false)
  return (
    <div className={'comp-box' + (focused || filled ? ' stacked' : '')}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      {children}
    </div>
  )
}
