import { useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type FormHTMLAttributes, type MouseEvent, type ReactNode } from 'react'

// ---- buttons that lock while their work runs -------------------------------------------------
// A tap is answered at once (the button dims and shows a spinner) and can't be sent twice: Form
// and Btn stay busy until the promise their handler returns settles. main.tsx also swallows a
// second tap on the same button within 600 ms, for the handlers that return nothing.

export function useBusy(): [boolean, (fn: () => unknown) => Promise<void>] {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = async (fn: () => unknown) => {
    if (lock.current) return
    lock.current = true
    let done = false
    // only show it when the work isn't instant (no flicker on local actions)
    const t = setTimeout(() => { if (!done && alive.current) setBusy(true) }, 0)
    try { await fn() } finally {
      done = true; clearTimeout(t); lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return [busy, run]
}

type FormProps = Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit' | 'children'> & {
  onSubmit?: (e: FormEvent<HTMLFormElement>) => unknown
  /** UI-70, a one-field form: Enter anywhere on the screen = the main button (when it is enabled), not
   *  only with the cursor in the field (a field filled in by a link, a phone that skipped autofocus) */
  enterAnywhere?: boolean
  children?: ReactNode | ((busy: boolean) => ReactNode)
}
export function Form({ onSubmit, children, enterAnywhere, ...rest }: FormProps) {
  const [busy, run] = useBusy()
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!enterAnywhere) return
    const on = (e: KeyboardEvent) => {
      const f = ref.current
      if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !f) return
      const t = e.target as HTMLElement | null
      if (t && f.contains(t)) return // the browser's own implicit submission
      if (t && t.closest('textarea, button, a, select, input, [contenteditable], dialog, [role=dialog]')) return
      const main = f.querySelector<HTMLButtonElement>('button:not([type=button]), input[type=submit]')
      if (!main || main.disabled || f.getAttribute('aria-busy')) return
      e.preventDefault(); f.requestSubmit(main)
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [enterAnywhere])
  return (
    <form {...rest} ref={ref} aria-busy={busy || undefined} {...(busy ? { inert: '' } : {})}
      onSubmit={(e) => { e.preventDefault(); void run(() => onSubmit?.(e)) }}>
      {typeof children === 'function' ? children(busy) : children}
    </form>
  )
}

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown }
export function Btn({ onClick, disabled, children, ...rest }: BtnProps) {
  const [busy, run] = useBusy()
  return <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} onClick={(e) => void run(() => onClick?.(e))}>{children}</button>
}
