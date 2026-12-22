import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'

// CH-93: the note editor's body (board notes/editor-laptop): Markdown typed as text and lightly styled
// as you type: the marks dimmed, headings bigger, bold bold, links blue; what you type is what is sent.
// A contentEditable whose spans are rebuilt from the text after each change (text nodes only, never
// HTML), with the caret put back by its offset in the text; undo and redo are its own (the browser's
// can't follow a rebuilt field). A typing method's composition (phones, Asian scripts) is left alone
// until it ends.

export interface NoteFieldApi {
  /** put TEXT where the caret is (or at the end), the caret after it */
  insert: (text: string) => void
  focus: () => void
}

type Props = {
  value: string
  onChange: (t: string) => void
  /** pictures pasted or dropped */
  onFiles?: (files: File[]) => void
  placeholder?: React.ReactNode
  label?: string
  maxLength?: number
}

const plainOnly = (() => { try { const d = document.createElement('div'); d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' } catch { return false } })()

export const NoteField = forwardRef<NoteFieldApi, Props>(function NoteField({ value, onChange, onFiles, placeholder, label = 'Body', maxLength = 60000 }, api) {
  const el = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const undo = useRef<{ t: string; c: number; at: number }[]>([])
  const redo = useRef<{ t: string; c: number }[]>([])
  const shown = useRef('') // the text the field shows now
  const last = useRef<{ t: string; c: number }>({ t: value, c: value.length })
  const change = useRef(onChange)
  change.current = onChange

  const put = (t: string, caret: number | null, record = true) => {
    const root = el.current
    if (!root) return
    if (t.length > maxLength) t = t.slice(0, maxLength)
    if (record && t !== last.current.t) {
      const now = Date.now()
      const top = undo.current[undo.current.length - 1]
      // typing within a second is one step
      if (!top || now - top.at > 1000 || Math.abs(t.length - last.current.t.length) > 1) undo.current.push({ ...last.current, at: now })
      else top.at = now
      if (undo.current.length > 200) undo.current.shift()
      redo.current = []
    }
    render(root, t)
    shown.current = t
    if (caret !== null && document.activeElement === root) setCaret(root, Math.min(caret, t.length))
    last.current = { t, c: caret ?? t.length }
    if (t !== value) change.current(t)
  }

  // the text from outside (a draft, the composer's words, a reset)
  useLayoutEffect(() => {
    if (value === shown.current || !el.current) return
    render(el.current, value)
    shown.current = value
    last.current = { t: value, c: value.length }
  }, [value])

  const sync = () => {
    const root = el.current
    if (!root || composing.current) return
    const t = textOf(root)
    const c = caretOf(root)
    put(t, c ?? t.length)
  }
  const replace = (text: string) => {
    const root = el.current
    if (!root) return
    const t = shown.current
    const [a, b] = selectionOf(root) ?? [t.length, t.length]
    put(t.slice(0, a) + text + t.slice(b), a + text.length)
  }
  const step = (from: typeof undo, to: typeof redo) => {
    const s = from.current.pop()
    if (!s) return
    to.current.push({ ...last.current, at: Date.now() } as never)
    put(s.t, s.c, false)
  }

  useImperativeHandle(api, () => ({
    insert: (text: string) => {
      const root = el.current
      if (!root) return
      if (document.activeElement !== root) { root.focus(); setCaret(root, last.current.c) }
      replace(text)
    },
    focus: () => { const root = el.current; if (root) { root.focus(); setCaret(root, last.current.c) } },
  }))

  useEffect(() => {
    const root = el.current
    if (!root) return
    // the browser's own undo can't follow a rebuilt field: ours instead
    const before = (e: InputEvent) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); step(undo, redo) }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); step(redo as never, undo as never) }
    }
    root.addEventListener('beforeinput', before)
    return () => root.removeEventListener('beforeinput', before)
  }, [])

  const keyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) step(redo as never, undo as never); else step(undo, redo); return }
    if (mod && !e.altKey && e.key.toLowerCase() === 'y') { e.preventDefault(); step(redo as never, undo as never); return }
    if (mod && !e.altKey && (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'i')) {
      e.preventDefault()
      const root = el.current!
      const [a, b] = selectionOf(root) ?? [0, 0]
      const m = e.key.toLowerCase() === 'b' ? '**' : '*'
      const t = shown.current
      put(t.slice(0, a) + m + t.slice(a, b) + m + t.slice(b), b + m.length * (a === b ? 1 : 2))
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !mod && !e.nativeEvent.isComposing) {
      e.preventDefault()
      const root = el.current!
      const t = shown.current
      const [a, b] = selectionOf(root) ?? [t.length, t.length]
      // a list goes on: "- ", "- [ ] ", "1. " again; an empty item ends the list
      const lineStart = t.lastIndexOf('\n', a - 1) + 1
      const line = t.slice(lineStart, a)
      const lm = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) )/.exec(line)
      if (lm && a === b) {
        if (line.length === lm[0].length) { put(t.slice(0, lineStart) + t.slice(a), lineStart); return }
        const next = lm[3] ? `${lm[1]}${Number(lm[3]) + 1}${lm[4]} ` : lm[1] + lm[2].replace(/\[[xX]\]/, '[ ]')
        put(t.slice(0, a) + '\n' + next + t.slice(b), a + 1 + next.length)
        return
      }
      put(t.slice(0, a) + '\n' + t.slice(b), a + 1)
    }
  }

  const files = (list: FileList | null | undefined) => [...(list ?? [])].filter((f) => f.type.startsWith('image/'))

  return (
    <div className="nf-wrap">
      {!value && placeholder && <div className="nf-ph" aria-hidden="true">{placeholder}</div>}
      <div ref={el} className="nf" role="textbox" aria-multiline="true" aria-label={label} tabIndex={0} spellCheck
        contentEditable={(plainOnly ? 'plaintext-only' : 'true') as never} suppressContentEditableWarning
        onInput={sync}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false; sync() }}
        onKeyDown={keyDown}
        onPaste={(e) => {
          e.preventDefault()
          const pics = files(e.clipboardData.files)
          if (pics.length && onFiles) { onFiles(pics); return }
          const t = e.clipboardData.getData('text/plain')
          if (t) replace(t.replace(/\r\n?/g, '\n'))
        }}
        onDrop={(e) => {
          const pics = files(e.dataTransfer.files)
          if (!pics.length) return
          e.preventDefault()
          // the caret where the picture was dropped
          const root = el.current!
          const r = (document as unknown as { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(e.clientX, e.clientY)
          if (r && root.contains(r.startContainer)) { root.focus(); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r) }
          onFiles?.(pics)
        }}
        onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) e.preventDefault() }}
        onCut={(e) => {
          const root = el.current!
          const sel = selectionOf(root)
          if (!sel || sel[0] === sel[1]) return
          e.preventDefault()
          e.clipboardData.setData('text/plain', shown.current.slice(sel[0], sel[1]))
          replace('')
        }}
        onCopy={(e) => {
          const sel = selectionOf(el.current!)
          if (!sel || sel[0] === sel[1]) return
          e.preventDefault()
          e.clipboardData.setData('text/plain', shown.current.slice(sel[0], sel[1]))
        }}
      />
    </div>
  )
})

// ---- the text in the field and the caret, as offsets in that text -------------------------

/** The field's text: its text nodes, a <br> as a line (the browser may add some), a block's start as a line. */
function textOf(root: Node): string {
  let out = ''
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) out += (c as Text).data
      else if (c.nodeName === 'BR') { if (!(c as HTMLElement).dataset.end) out += '\n' }
      else {
        const block = c.nodeName === 'DIV' || c.nodeName === 'P'
        if (block && out && !out.endsWith('\n')) out += '\n'
        walk(c)
      }
    }
  }
  walk(root)
  return out.replace(/ /g, ' ')
}

function offsetAt(root: HTMLElement, node: Node, off: number): number {
  const r = document.createRange()
  r.selectNodeContents(root)
  try { r.setEnd(node, off) } catch { return textOf(root).length }
  const box = document.createElement('div')
  box.appendChild(r.cloneContents())
  return textOf(box).length
}
function caretOf(root: HTMLElement): number | null {
  const s = getSelection()
  if (!s?.rangeCount || !root.contains(s.focusNode)) return null
  return offsetAt(root, s.focusNode!, s.focusOffset)
}
function selectionOf(root: HTMLElement): [number, number] | null {
  const s = getSelection()
  if (!s?.rangeCount) return null
  const r = s.getRangeAt(0)
  if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null
  return [offsetAt(root, r.startContainer, r.startOffset), offsetAt(root, r.endContainer, r.endOffset)]
}
function setCaret(root: HTMLElement, at: number) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let left = at
  let n: Node | null
  let lastText: Text | null = null
  while ((n = w.nextNode())) {
    const t = n as Text
    lastText = t
    if (left <= t.data.length) { place(t, left); return }
    left -= t.data.length
  }
  if (lastText) place(lastText, lastText.data.length)
  else { const s = getSelection(); s?.collapse(root, 0) }
}
function place(n: Node, off: number) {
  const s = getSelection()
  if (!s) return
  const r = document.createRange()
  r.setStart(n, off)
  r.collapse(true)
  s.removeAllRanges()
  s.addRange(r)
}

// ---- the light styling: spans around the marks (class mk), headings, bold, links, code --------

function span(cls: string, ...kids: (Node | string)[]) {
  const s = document.createElement('span')
  s.className = cls
  for (const k of kids) s.append(k)
  return s
}

const INLINE = /(\*\*|__)(?=\S)([^\n]*?\S)\1|`([^`\n]+)`|!\[([^\]\n]*)\]\(([^)\s]*)\)|\[([^\]\n]+)\]\(([^)\s]*)\)|(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])|~~(?=\S)([^\n]*?\S)~~/g

function inline(text: string): (Node | string)[] {
  const out: (Node | string)[] = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    let i = m.index!
    if (m[8] !== undefined) { i += m[8].length }
    if (i > at) out.push(text.slice(at, i))
    if (m[1]) out.push(span('nb', span('mk', m[1]), ...inline(m[2]), span('mk', m[1])))
    else if (m[3] !== undefined) out.push(span('nc', span('mk', '`'), m[3], span('mk', '`')))
    else if (m[5] !== undefined) out.push(span('npic', span('mk', '!['), m[4], span('mk', '](' + m[5] + ')')))
    else if (m[6] !== undefined) out.push(span('nl', span('mk', '['), span('ln', ...inline(m[6])), span('mk', '](' + m[7] + ')')))
    else if (m[9] !== undefined) out.push(span('ni', span('mk', '*'), ...inline(m[9]), span('mk', '*')))
    else if (m[10] !== undefined) out.push(span('ns', span('mk', '~~'), ...inline(m[10]), span('mk', '~~')))
    at = m.index! + m[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

function render(root: HTMLElement, text: string) {
  const frag = document.createDocumentFragment()
  const lines = text.split('\n')
  let code = false
  lines.forEach((line, i) => {
    if (i) frag.append('\n')
    if (/^```/.test(line)) { code = !code; frag.append(span('ncode mk', line)); return }
    if (code) { frag.append(span('ncode', line)); return }
    const h = /^(#{1,6} )(.*)$/.exec(line)
    if (h) { frag.append(span('nh nh' + Math.min(h[1].length - 1, 3), span('mk', h[1]), ...inline(h[2]))); return }
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) { frag.append(span('mk', line)); return }
    const q = /^(> ?)(.*)$/.exec(line)
    if (q) { frag.append(span('nq', span('mk', q[1]), ...inline(q[2]))); return }
    const l = /^(\s*(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] ))(.*)$/.exec(line)
    if (l) { frag.append(span('mk', l[1]), ...inline(l[2])); return }
    if (line.includes('|') && /^\s*\|/.test(line)) {
      for (const part of line.split(/(\|)/)) frag.append(part === '|' ? span('mk', '|') : /^\s*:?-{3,}:?\s*$/.test(part) ? span('mk', part) : part)
      return
    }
    frag.append(...inline(line))
  })
  // an empty last line needs something to stand on
  if (text.endsWith('\n') || !text) { const br = document.createElement('br'); br.dataset.end = '1'; frag.append(br) }
  root.replaceChildren(frag)
}
