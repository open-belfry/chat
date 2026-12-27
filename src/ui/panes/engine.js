// Sliding panes (Xavier, 23–24 Dec: "it has to feel slick and physical, like sliding panes / doors"). One file, no
// framework, no styles written as text: for the chat and for the belfry's server pages.
//
// The model, the same at every width:
//  - a pane slides out from under the one on its left, over whatever was there; it never pushes that away. What is
//    under it stays as it was: slide the top one back and it is there again. Every pane keeps the stack of what was
//    opened from it; the menu keeps the stack of places;
//  - what is on top, from left to right, is a strip on an elastic, always in the same order. No room left: it goes left,
//    its first panes under the menu (an edge of each still shows); point at one and the strip moves until it is whole;
//  - the first one slides in under the menu too, what was opened from it stays; the menu folds to its icons and back;
//  - on a phone it moves like any iPhone app (Xavier, 24 Dec): the new screen comes in from the right, over the one on
//    show, which moves a third to the left and dims; back, or a finger pulling right, takes it off again;
//  - a pane's header can fold out: more of it slides down from under its bar, over the content (data-pane-more). It is a
//    roller blind: pull it further than it goes and let go, and it rolls up by itself.
// Every movement is a spring that keeps its speed: grab, throw or change your mind at any moment.
//
//   const p = new Panes(stage, { menu })
//   p.go('members', () => el, size)     a place of the menu: out over the rest; again: back in
//   p.toggle(row, () => el, size)       opens it from that row (in a pane); the same row again: back in; a row whose
//                                       pane lies underneath: that one comes out over the others. ROW gets aria-current
//   p.close(el)   p.show(el)            back in; whole, when it is half hidden
//   p.tuck(on)    p.fold(on)            the first pane in under the menu, or out; the menu to its icons, or whole
//   p.to([{ key, size }], make)          the strip an address stands for; p.keys: the one on top
//   p.more(el, on)                      its header folded out, or in
//   size = { width, min, max, grow }    p.on = { change(), closed(el), place(key) }   p.feel = { speed, bounce, slow }
// In a pane: data-pane-bar on its bar (dragged sideways: the pane; down: its header), data-pane-more on what folds
// out, data-more on what toggles it, data-pane-in on what slides it back, data-no-drag on what moves sideways by itself.

class Spring {
  constructor(x) { this.x = x; this.to = x; this.v = 0 }
  step(dt, k, c) { // small fixed steps: the same movement at 60 and at 120 frames a second
    for (let t = dt; t > 0; t -= 1 / 240) {
      const h = Math.min(t, 1 / 240)
      this.v += (k * (this.to - this.x) - c * this.v) * h
      this.x += this.v * h
    }
    if (Math.abs(this.to - this.x) < 0.3 && Math.abs(this.v) < 6) { this.x = this.to; this.v = 0; return false }
    return true
  }
}
const band = (d, room) => (room * d) / (room + Math.abs(d)) // the further past the stop, the harder it pulls
/** What is written in a pane is read there only while at least half its width shows (docs/panes.md rule 11;
 *  vectors/read-on-show.json, "panes"). STAGE: the width panes have; X, W: the pane's left edge and width; OVER: how far
 *  to the right what lies over it reaches. */
export const paneReads = (stage, x, w, over) => Math.min(x + w, stage) - Math.max(x, over, 0) >= w / 2 - 0.5
const make = (cls, attrs = {}) => { const e = document.createElement('div'); e.className = cls; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e }
const topOf = (stack) => stack.findLast((p) => !p.out)
const pathFrom = (p) => { const l = []; for (; p; p = topOf(p.kids)) l.push(p); return l }
const branch = (p) => [p, ...p.kids.flatMap(branch)]
const UNDER = 0.3 // a phone: how far the screen underneath moves along
const GAP = 12 // so far under the menu that its shadow is gone too

class Panes {
  constructor(stage, opts = {}) {
    this.stage = stage
    this.oneBelow = opts.oneBelow ?? 760 // narrower than this: one pane at a time
    this.feel = { speed: 300, bounce: 0.12, slow: 1, ...opts.feel }
    this.on = opts.on ?? {}
    this.bar = opts.bar ?? '[data-pane-bar]'
    this.menu = opts.menu ?? null // lies over the panes' left end
    this.menuW = { wide: 200, narrow: 60, ...opts.menuW }
    this.folded = !!opts.folded
    this.inset = new Spring(0)
    this.cam = new Spring(0) // a phone: which screen is on show (0, W, 2W…), and everything between two of them
    this.peek = opts.peek ?? 28 // what always shows of a hidden pane of the strip
    this.deep = opts.deep ?? 12 // how many wait on one stack
    this.roots = [] // the stack of places; the last one is on top. A pane's own stack: kids
    this.by = new Map() // element → pane
    this.src = 0 // where a movement starts: the panes further away follow a touch later
    this.raf = 0
    this.full = stage.clientWidth // read when it changes, never while moving (it would lay the page out on every frame)
    this.ord = null // the order from the top down, until a stack changes
    this.still = matchMedia('(prefers-reduced-motion: reduce)')
    stage.classList.add('panes')
    this.ro = new ResizeObserver(() => { this.full = stage.clientWidth; this.#layout(true); this.on.resize?.() }); this.ro.observe(stage)
    this.#listen()
    this.#layout(true)
  }

  // ---- what is where -------------------------------------------------------------------------------------------------
  /** The strip on top, left to right. */
  get list() { return pathFrom(topOf(this.roots)) }
  get root() { return topOf(this.roots) }
  get last() { return this.list.at(-1)?.el ?? null }
  get one() { return this.full < this.oneBelow }
  /** The place P belongs to. Several lie on top of each other; what one still sees of a lower one stays in use as it is. */
  #rootOf(p) { while (p.up) p = p.up; return p }
  /** Is P, of a lower place, free of everything that lies over it? */
  #clear(p) {
    const o = this.#order(), own = new Set(); for (let q = p.up; q; q = q.up) own.add(q)
    return !o.slice(0, o.indexOf(p)).some((q) => !q.out && !own.has(q) && q.x.to < p.x.to + p.now - 1 && q.x.to + q.now > p.x.to + 1)
  }
  get #W() { return this.full - this.inset.to }
  get #edge() { return this.one ? 0 : this.peek }
  at(el) { return this.list.findIndex((p) => p.el === el) }
  #stackOf(p) { return p.up ? p.up.kids : this.roots }
  /** From the top down: a pane, then what was opened from it, the newest first. */
  #order() { if (this.ord) return this.ord; const o = []; const add = (s) => { for (let i = s.length; i--;) { o.push(s[i]); add(s[i].kids) } }; add(this.roots); return (this.ord = o) }
  /** The right edge a pane comes out from. LIVE: where it is now, not where it goes. */
  #from(p, live) { const u = p.up; return !u || (u.tucked && !u.up) ? 0 : (live ? u.x.x : u.x.to) + u.now }
  #takes(p) { return p.tucked && !p.up ? 0 : p.now }
  #sum(l) { return l.reduce((n, p) => n + this.#takes(p), 0) }

  // ---- opening and going back ------------------------------------------------------------------------------------------
  go(key, build, size = {}) {
    const top = this.root, p = this.roots.find((r) => r.key === key)
    if (this.one) { // a phone's tabs: there at once
      if (p && p === top) { const k = topOf(p.kids); if (k) this.close(k.el); return }
      for (const r of this.roots) branch(r).forEach((q) => this.#gone(q))
      this.roots = []; this.ord = null
      this.#take(build(), null, size).key = key; this.#layout(true)
    } else if (!p || p.out) {
      if (p) this.#lift(p)
      else {
        // a place of which nothing shows doesn't wait underneath
        if (top?.tucked && !topOf(top.kids)) top.out = true
        const n = this.#take(build(), null, size); n.key = key
        this.#start(n)
      }
      this.src = 0; this.#reveal(0); this.#move()
    } else if (p !== top) { p.tucked = false; this.#lift(p); this.src = 0; this.#reveal(0); this.#move() }
    else if (p.tucked) this.tuck(false)
    else if (!this.whole(p.el)) this.show(p.el)
    else if (this.roots.some((r) => r !== p && !r.out)) this.#back(p)
    else this.tuck(true)
    this.#tell()
  }

  toggle(row, build, size = {}) {
    const up = this.by.get(row.closest('.pane')), p = up?.kids.find((k) => k.from === row)
    if (p && !p.out && p === topOf(up.kids)) { this.close(p.el); return null }
    if (p) { this.#lift(p); this.src = p.depth; this.#reveal(p.depth, this.#rootOf(p)); this.#move(); this.#tell(); return p.el }
    const el = build()
    this.open(el, { after: up.el, from: row, ...size })
    return el
  }

  open(el, { after = this.last, from = null, focus = true, key = null, ...size } = {}) {
    const p = this.#take(el, this.by.get(after) ?? null, size)
    p.from = from; p.key = key
    this.src = p.depth
    this.#start(p); this.#reveal(p.depth, this.#rootOf(p)); this.#move()
    if (focus) (el.querySelector('[data-pane-title]') ?? el).focus({ preventScroll: true })
    this.#tell()
    return p
  }

  /** Back in under the one on its left, with everything opened from it; what was under it is there again. */
  close(el = this.last, v = 0) {
    const p = this.by.get(el)
    if (!p || p.out) return
    if (!p.up) { // the first one: in under the menu; what it opened stays, unless there is nothing or another place waits
      if (this.one) return
      if (v) p.x.v = v
      if (topOf(p.kids) || !this.roots.some((r) => r !== p && !r.out)) return this.tuck(true)
    }
    this.#back(p, v)
    this.#tell()
    ;(p.from ?? this.by.get(this.last)?.el)?.focus?.({ preventScroll: true })
  }
  #back(p, v = 0) {
    p.out = true; p.el.inert = true
    if (v) for (const q of branch(p)) q.x.v = v
    const r = p.up ? this.#rootOf(p) : this.root // only its own place moves: what lies over it, or under, stays
    if (r) { r.free = false; if (r.tucked && !topOf(r.kids)) r.tucked = false } // nothing else to show: it comes out
    this.src = Math.max(0, p.depth - 1)
    this.#reveal(Math.min(p.depth, pathFrom(r).length - 1), r); this.#move()
  }

  /** The keys on top, left to right: what an address stands for. */
  get keys() { return this.list.map((p) => p.key) }
  /** The keys from its place up to the pane EL is in. */
  keysTo(el) { const l = []; for (let p = this.by.get(el?.closest?.('.pane')); p; p = p.up) l.unshift(p.key); return l }
  isPlace(key) { return this.roots.some((p) => p.key === key && !p.out) }
  has(key) { for (const p of this.by.values()) if (p.key === key && !p.out) return true; return false }
  /** Bring the strip to STEPS [{ key, size }], moving no more than that takes: what is the same stays, what lies underneath
   *  comes out again, the rest is built (MAKE(step) → its element). BACK: a step back, what is on top slides away. */
  to(steps, make, { back = false } = {}) {
    if (!steps.length) return
    const had = this.list, first = !had.length
    let k = 0
    while (k < had.length && k < steps.length && had[k].key === steps[k].key) k++
    if (k === had.length && k === steps.length) { this.show(this.last); return }
    if (k === 0 && this.one && had.length) { for (const r of this.roots) branch(r).forEach((q) => this.#gone(q)); this.roots = []; this.ord = null }
    let up = k ? had[k - 1] : null, fresh = first || (this.one && k === 0)
    const drop = (q) => { q.out = true; q.el.inert = true }
    for (let i = k; i < steps.length; i++) {
      const stack = up ? up.kids : this.roots, at = stack.findLast((q) => q.key === steps[i].key && !q.out)
      if (at) {
        if (back) for (let j = stack.length; stack[--j] !== at;) drop(stack[j]); else this.#lift(at)
        up = at
      } else {
        const q = this.#take(make(steps[i]), up, steps[i].size ?? {}); q.key = steps[i].key
        this.#start(q); up = q
      }
    }
    for (const q of up.kids) if (!q.out) drop(q) // further than the address goes
    const r = this.root
    r.free = false; r.tucked = false; this.src = Math.max(0, k - 1); this.ord = null
    this.#reveal(this.list.length - 1); if (fresh) this.#layout(true); else this.#move()
    this.#tell()
  }

  /** EL is the pane of KEY from now on: the same page under another address. */
  rename(el, key) { const p = this.by.get(el); if (p) p.key = key }

  /** EL whole: the strip moves as far as that takes, no further. */
  show(el) {
    const k = this.at(el), p = this.list[k], r = this.root
    if (!p || this.one) return
    if (p.tucked && k === 0) return this.tuck(false)
    const was = r.off, free = r.free
    this.src = k; this.#reveal(k)
    if (r.off === was && !free) return
    r.free = false
    this.#move()
  }
  /** Is EL wholly in view? */
  whole(el) { const p = this.by.get(el); return !!p && this.at(el) >= 0 && !(p.tucked && !p.up) && p.x.to >= -1 && p.x.to + p.now <= this.#W + 1 }
  /** Everything away, at once. */
  clear() { for (const p of [...this.by.values()]) this.#gone(p); this.roots = []; this.ord = null; this.#layout(true); this.#tell() }
  tuck(on) {
    const r = this.root
    if (this.one || !r) return
    r.tucked = on; r.free = false; this.src = 0
    this.#reveal(on ? this.list.length - 1 : 0); this.#move(); this.#tell()
  }
  fold(on) { this.folded = on; this.src = 0; this.#layout(); if (this.root) { this.root.free = false; this.#reveal(this.list.length - 1) } this.#move() }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.ro.disconnect(); this.off.abort(); this.on = {}; for (const p of [...this.by.values()]) this.#gone(p); this.roots = [] }

  // ---- a pane --------------------------------------------------------------------------------------------------------------
  #take(el, up, o) {
    const n = (v, d) => (Number(v) > 0 ? Number(v) : d)
    const p = { el, up, kids: [], depth: up ? up.depth + 1 : 0, from: null, out: false, off: 0, free: false, tucked: false,
      w: n(o.width, 380), min: n(o.min, 280), max: n(o.max, 900), grow: !!o.grow, set: 0, now: 0, x: new Spring(0), sw: null }
    el.classList.add('pane')
    el.setAttribute('data-mostly-under', '') // until half of it is out
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1
    p.dark = make('pane-dark')
    p.grip = make('pane-grip', { role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Resize this pane' })
    p.grip.addEventListener('pointerdown', (e) => this.#resize(e, p))
    p.grip.addEventListener('dblclick', () => { p.set = 0; this.root.free = false; this.#move() })
    p.grip.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -24, ArrowRight: 24 }[e.key]
      if (!d) return
      e.preventDefault(); this.show(el); this.root.free = true; this.src = p.depth
      p.set = Math.max(p.min, Math.min(this.#most(p), p.now + d)); this.#move()
    })
    el.append(p.dark, p.grip)
    this.#header(p)
    if (el.parentNode !== this.stage) this.stage.append(el)
    this.by.set(el, p)
    const stack = up ? up.kids : this.roots
    stack.push(p); this.ord = null
    // the ones at the bottom of a high stack go, if nothing of them shows
    while (stack.length > this.deep) { const q = stack[0]; if (!branch(q).every((b) => this.#hidden(b))) break; branch(q).forEach((b) => this.#gone(b)); stack.shift() }
    this.ord = null
    this.#sizes(pathFrom(this.#rootOf(p)))
    return p
  }
  #gone(p) { this.by.delete(p.el); this.ord = null; p.ro?.disconnect(); p.el.remove(); p.el.inert = false; p.dark.remove(); p.grip.remove(); this.on.closed?.(p.el) }
  /** Under the pane it comes out from, whole. */
  #start(p) { p.x.x = this.one ? p.depth * this.#W : this.#from(p, true) - p.now - (p.up ? 0 : GAP); p.x.v = 0 }
  /** Is P wholly covered by what lies over it? */
  #hidden(p) {
    if (this.one) return false
    const o = this.#order(), over = o.slice(0, o.indexOf(p)).map((q) => [q.x.x, q.x.x + q.now]).sort((a, b) => a[0] - b[0])
    let x = Math.max(0, p.x.x)
    for (const [a, b] of over) if (a <= x + 1 && b > x) x = b
    return x >= Math.min(p.x.x + p.now, this.#W) - 1
  }
  /** To the top of its stack. What nobody can see of it starts from under its left one again and slides over the rest. */
  #lift(p) {
    const stack = this.#stackOf(p), was = p.out, l = pathFrom(p), hid = l.map((q) => !was && this.#hidden(q))
    stack.splice(stack.indexOf(p), 1); stack.push(p); this.ord = null
    p.out = false
    l.forEach((q, i) => { if (hid[i]) this.#start(q) })
  }

  // ---- widths and places -----------------------------------------------------------------------------------------------------
  /** How far left a strip can go (0: all of it fits). */
  #room(l) { return Math.min(0, this.#W - this.#sum(l)) }
  #sizes(l) {
    const one = this.one, W = this.#W, end = l.length - 1, edges = this.#edge * Math.max(0, end - (l[0]?.tucked ? 1 : 0))
    l.forEach((p, i) => {
      if (p.sw) return
      let w = one ? W : p.set || p.w
      if (!one && !p.set && p.grow && i === end) w = Math.max(p.min, Math.min(p.max, W - this.#sum(l.slice(0, i)))) // the last takes the room there is
      this.#width(p, one ? w : Math.min(w, W - edges))
    })
  }
  #width(p, w) { if (w !== p.now) { p.now = w; p.el.style.width = w + 'px' } }
  #reveal(k, r = this.root) {
    const l = pathFrom(r)
    if (!r) return
    this.#sizes(l)
    const x = this.#sum(l.slice(0, k)), w = this.#takes(l[k]), e = this.#edge, before = k - (r.tucked && k > 0 ? 1 : 0), after = l.length - 1 - k
    let off = Math.max(this.#room(l), Math.min(0, r.off))
    if (x + w + off > this.#W - e * after) off = this.#W - e * after - x - w
    if (x + off < e * before) off = Math.min(0, e * before - x)
    r.off = this.one ? 0 : off
  }
  #move() { this.#layout(); this.#run() }
  /** AT ONCE: no movement (the first time, the window's own size changing). */
  #layout(atOnce) {
    const one = this.one
    this.inset.to = one || !this.menu ? 0 : this.folded ? this.menuW.narrow : this.menuW.wide
    if (atOnce) { this.inset.x = this.inset.to; this.inset.v = 0 }
    const W = this.#W, e = this.#edge, top = this.root
    if (W <= 0) return
    this.stage.classList.toggle('one', one)
    // P and what it carries underneath: each stack against the edge it came out from; those going back, under it
    const place = (p, x) => { p.x.to = x; for (const k of p.kids) place(k, x + p.now - (k.out ? this.#sum(pathFrom(k)) : 0)) }
    for (const r of this.roots) {
      const l = pathFrom(r), end = l.length - 1
      if (r.out) { place(r, -l.reduce((n, p) => n + p.now, 0) - GAP); continue }
      if (one) r.tucked = false
      if (atOnce) { r.free = false; if (r === top) this.#reveal(end) }
      this.#sizes(l)
      if (!r.free && !one) r.off = Math.max(this.#room(l), Math.min(0, r.off))
      let x = r.off
      l.forEach((p, i) => {
        let to = one ? i * W : Math.max(x, e * (i - (r.tucked ? 1 : 0) + 1) - p.now) // an edge of it shows, at the left
        if (!one) to = Math.min(to, W - e * (end - i + 1)) // and at the right
        if (i === 0 && r.tucked) to = -p.now - GAP
        x += this.#takes(p)
        p.x.to = to
      })
      l.forEach((p, i) => {
        const at = l[i + 1]?.x.to ?? (i === 0 && r.tucked ? 0 : p.x.to + p.now)
        for (const k of p.kids) if (k !== l[i + 1]) place(k, one ? (i + 1) * W : at - (k.out ? this.#sum(pathFrom(k)) : 0))
        p.el.inert = (one && (i < end || r !== top)) || (i === 0 && r.tucked)
      })
    }
    this.cam.to = one ? Math.max(0, this.list.length - 1) * W : 0
    if (atOnce || !one) { this.cam.x = this.cam.to; this.cam.v = 0 }
    const o = one ? [...this.#order()] : this.#order()
    if (one) o.sort((a, b) => b.depth - a.depth) // the newest screen lies on top
    o.forEach((p, i) => { p.el.style.zIndex = String(o.length - i); if (atOnce) { p.x.x = p.x.to; p.x.v = 0 } })
    if (atOnce) { this.#paint(); this.#rest() }
  }
  #paint() {
    const m = this.inset.x
    if (this.menu) this.menu.style.width = this.one ? '' : m.toFixed(1) + 'px'
    const one = this.one
    let turned = false
    let over = -1e6 // how far what lies over it reaches: the more of a pane is covered, the darker it is
    for (const p of this.#order()) {
      const d = p.x.x - this.cam.x // a phone: how far right of the screen on show
      p.dark.style.opacity = (one ? Math.min(1, Math.max(0, -d / this.#W)) * 0.16 : Math.max(0, Math.min(1, (over - p.x.x) / p.now)) * 0.28).toFixed(3)
      p.el.style.transform = `translate3d(${(one ? (d < 0 ? d * UNDER : d) : m + p.x.x).toFixed(2)}px,0,0)`
      const under = !(one ? paneReads(this.#W, d, this.#W, -1e6) : paneReads(this.full - m, p.x.x, p.now, over)) // as it is now, not where it goes
      if (under !== p.el.hasAttribute('data-mostly-under')) { p.el.toggleAttribute('data-mostly-under', under); turned = true }
      over = Math.max(over, p.x.x + p.now)
      if (p.y) {
        const h = p.y
        h.clip.classList.toggle('open', h.open || h.s.x > 0.5)
        const past = Math.max(0, h.s.x - h.h) // pulled further than it goes: it stretches
        h.box.style.transform = past ? `scale(1,${(1 + past / h.h).toFixed(4)})` : `translate3d(0,${(h.s.x - h.h).toFixed(2)}px,0)`
        h.dim.style.opacity = (Math.max(0, Math.min(1, h.s.x / (h.h || 1))) * 0.32).toFixed(3)
      }
    }
    if (turned) this.on.covers?.()
  }
  #run() {
    if (this.raf) return
    let was = performance.now()
    const tick = (now) => {
      this.raf = 0
      const dt = Math.min(0.032, (now - was) / 1000) / this.feel.slow, still = this.still.matches
      was = now
      const k = this.feel.speed, c = 2 * (1 - this.feel.bounce) * Math.sqrt(k)
      const step = (s, soft = 1, damp = 1) => { if (still) { s.x = s.to; s.v = 0; return false } return s.step(dt, k * soft, c * Math.sqrt(soft) * damp) }
      let moving = step(this.inset)
      if (this.cam.held) moving = true; else moving = this.#pan(step) || moving
      const all = [...this.by.values()]
      for (const p of all) {
        // on an elastic: the further from where it starts, the softer
        if (p.held) moving = true
        else moving = step(p.x, this.one || p.out ? 1 : Math.max(0.45, 0.8 ** Math.abs(p.depth - this.src))) || moving
        if (p.y && !p.y.held) {
          const y = p.y.s
          moving = step(y, p.y.roll ? 1.3 : 1, p.y.roll ? 0.35 : 1) || moving
          if (y.x < 0 && !p.y.open) { y.x = 0; y.v = y.v < -160 ? -y.v * 0.3 : 0; if (!y.v) p.y.roll = false; else moving = true } // it hits its stop: a small knock
        }
        if (p.sw) { // a width let go past its stop comes back
          if (!step(p.sw)) { this.#width(p, p.sw.to); p.sw = null } else { this.#width(p, p.sw.x); moving = true }
          this.#follow()
        }
      }
      for (const p of all) { // gone once nothing of it shows
        if (!p.out || !this.by.has(p.el)) continue
        const edge = this.#from(p, true), b = branch(p)
        if (moving && (this.one || !b.every((q) => q.x.x + q.now <= edge + 0.5))) continue
        const s = this.#stackOf(p); s.splice(s.indexOf(p), 1); this.ord = null
        b.forEach((q) => this.#gone(q))
      }
      this.#paint()
      if (moving) this.raf = requestAnimationFrame(tick); else this.#rest()
    }
    for (const p of this.by.values()) this.#shown(p, true)
    this.raf = requestAnimationFrame(tick)
  }
  #shown(p, on) { if (p.gone !== !on) { p.gone = !on; p.el.style.contentVisibility = on ? '' : 'hidden' } }
  /** Nothing moves any more: what lies wholly under others isn't drawn until something moves again. */
  #rest() {
    if (this.raf) return
    const cur = this.one ? this.list.length - 1 : -1
    for (const p of this.by.values()) this.#shown(p, this.one ? p.depth === cur && !p.out && p === this.list[cur] : !this.#hidden(p))
    this.on.rest?.()
  }
  /** A phone, one step from one screen to the next: no bounce, and never past it. */
  #pan(step) {
    const c = this.cam, side = Math.sign(c.to - c.x), moving = step(c, 1, 1 / (1 - this.feel.bounce))
    if (side && Math.sign(c.to - c.x) === -side) { c.x = c.to; c.v = 0; return false }
    return moving
  }
  #tell() {
    // the row a pane came from is marked while that pane is on top
    const rows = new Map()
    for (const p of this.by.values()) if (p.from) rows.set(p.from, rows.get(p.from) || (!p.out && p === topOf(this.#stackOf(p))))
    for (const [row, on] of rows) if (on) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current')
    const r = this.root
    this.on.place?.(r && !r.tucked ? r.key : null) // the menu marks the place whose first pane is out
    this.on.change?.()
  }

  // ---- the header folds out -----------------------------------------------------------------------------------------------------
  #header(p) {
    const more = p.el.querySelector('[data-pane-more]'), bar = p.el.querySelector(this.bar)
    if (!more || !bar) return
    const clip = make('pane-clip'), box = make('pane-more'), pull = make('pane-pull', { 'aria-hidden': 'true' }), dim = make('pane-dim')
    const inside = make('pane-in'); inside.append(...more.childNodes); more.append(inside) // its own height, whatever the frame's
    more.replaceWith(dim, clip); clip.append(box); box.append(more, pull)
    bar.classList.add('pane-bar')
    p.y = { clip, box, dim, bar, more, s: new Spring(0), h: 0, open: false }
    more.inert = true
    const size = () => {
      const h = Math.min(inside.offsetHeight + 22, Math.max(120, p.el.clientHeight - bar.offsetHeight - 70))
      if (h === p.y.h) return
      p.y.h = h; clip.style.top = bar.offsetHeight + 'px'; clip.style.height = h + 110 + 'px'; box.style.height = h + 'px'
      if (p.y.open) { p.y.s.to = h; this.#run() }
      this.#paint()
    }
    p.ro = new ResizeObserver(size); p.ro.observe(inside); p.ro.observe(p.el)
    dim.addEventListener('click', () => this.more(p.el, false))
  }
  more(el, on) {
    const p = this.by.get(el), h = p?.y
    if (!h) return
    h.open = on ?? !h.open
    h.s.to = h.open ? h.h : 0
    h.more.inert = !h.open
    h.dim.classList.toggle('open', h.open)
    for (const b of el.querySelectorAll('[data-more]')) b.setAttribute('aria-expanded', String(h.open))
    this.#run()
  }

  // ---- hands -------------------------------------------------------------------------------------------------------------------------
  #listen() {
    const stage = this.stage, signal = (this.off = new AbortController()).signal
    stage.addEventListener('pointerdown', (e) => this.#grab(e), { signal })
    // pointing at a half-hidden pane brings it out; only when the pointer itself moves, never because a pane slid under it
    let at = '', wait = 0
    stage.addEventListener('pointermove', (e) => {
      if (this.one || this.busy || e.pointerType !== 'mouse' || at === e.clientX + ',' + e.clientY) return
      at = e.clientX + ',' + e.clientY
      const el = e.target.closest('.pane')
      if (el === this.over) return
      this.over = el; clearTimeout(wait)
      if (el) wait = setTimeout(() => { if (this.over === el && !this.busy) this.show(el) }, 70)
    }, { signal })
    stage.addEventListener('pointerleave', () => { this.over = null; clearTimeout(wait) }, { signal })
    // two fingers sideways on a trackpad move the strip
    stage.addEventListener('wheel', (e) => {
      const r = this.root
      if (this.one || !r || e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.target.closest('[data-no-drag]')) return
      e.preventDefault()
      r.free = true; r.off = Math.max(this.#room(this.list), Math.min(0, r.off - e.deltaX)); this.#move()
    }, { passive: false, signal })
    stage.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) this.show(e.target.closest('.pane')) }, { signal })
    stage.addEventListener('click', (e) => {
      if (this.dragged) { e.preventDefault(); e.stopPropagation(); this.dragged = false; return } // a drag is not a click on what was under the finger
      const p = this.by.get(e.target.closest('.pane'))
      if (!p) return
      if (this.at(p.el) < 0) { // of a lower place: in full view it is used where it is, its caret always; else it, and what it came from, come out over the others
        if (e.target.closest('[data-pane-in]') || this.#clear(p)) { if (e.target.closest('[data-more]')) this.more(p.el); return }
        const up = []; for (let q = p; q; q = q.up) up.unshift(q)
        for (const q of up) if (q !== topOf(this.#stackOf(q))) this.#lift(q)
        this.src = p.depth; this.#reveal(Math.max(0, this.at(p.el))); this.#move(); this.#tell()
      } else this.show(p.el) // first whole, then what the click does
      if (e.target.closest('[data-more]')) this.more(p.el)
    }, { capture: true, signal })
  }

  /** After a width changed by hand: what is right of it stays against its edge. */
  #follow() {
    const all = [...this.by.values()], before = all.map((p) => p.x.to)
    this.#layout()
    all.forEach((p, i) => { p.x.x += p.x.to - before[i] })
  }
  /** The widest it can be: its own limit, and an edge of what follows still shows. */
  #most(p) { return Math.max(p.min, Math.min(p.max, this.#W - p.x.to - this.#edge * (this.list.length - 1 - p.depth))) }
  #resize(e, p) {
    if (e.button || this.one || this.at(p.el) < 0) return
    e.preventDefault(); e.stopPropagation()
    const S = this.stage.getBoundingClientRect().left
    this.show(p.el); this.root.free = true; this.src = p.depth; this.#run() // whole first; then its left side stays where it is
    const off = e.clientX - (S + this.inset.x + p.x.x + p.now) // where on the bar it was taken
    p.grip.setPointerCapture(e.pointerId); p.grip.classList.add('on'); this.stage.classList.add('resizing'); this.busy = true
    const most = this.#most(p)
    let w = p.now
    const move = (m) => {
      w = m.clientX - off - S - this.inset.x - p.x.x // the bar is where the pointer is
      p.set = w < p.min ? p.min + band(w - p.min, 120) : w > most ? most + band(w - most, 120) : w
      this.#follow(); this.#paint()
    }
    const up = () => {
      p.grip.removeEventListener('pointermove', move); p.grip.removeEventListener('pointerup', up); p.grip.removeEventListener('pointercancel', up)
      p.grip.classList.remove('on'); this.stage.classList.remove('resizing'); this.busy = false
      if (w < p.min * 0.6) { p.set = 0; return this.close(p.el) } // pushed all the way: back in
      if (w < p.min || w > most) { p.sw = new Spring(p.now); p.sw.to = p.set = w < p.min ? p.min : most; this.#run() }
      this.on.sized?.(p.el, p.set)
    }
    p.grip.addEventListener('pointermove', move); p.grip.addEventListener('pointerup', up); p.grip.addEventListener('pointercancel', up)
  }

  /** Taking a pane by its bar. Pushed left it goes back under the one on its left, and uncovers what is under it (the
   *  first: under the menu, the strip with it); pulled right the whole strip comes along, tighter and tighter once it is
   *  at its end; down or up: its header. On a phone, from anywhere: the door on the left is pulled shut. */
  #grab(e) {
    this.dragged = false
    if (e.button || e.target.closest('.pane-grip, input, textarea, select, [contenteditable], [data-no-drag]')) return
    const one = this.one, el = e.target.closest('.pane'), L = this.list, i = this.at(el), p = L[i], r = L[0]
    if (!p) return
    const onBar = !!e.target.closest(this.bar + ', .pane-pull'), h = onBar ? p.y : null, side = one ? i > 0 : onBar
    if (!h && !side) return
    const x0 = e.clientX, y0 = e.clientY
    let way = '', from = 0, at = [], trail = [], d = 0, off0 = 0
    // everything moves with the pane of the strip it hangs from; what lies UNDER the one taken stays
    const all = [...this.by.values()], owner = all.map((q) => { let o = q; while (o && !L.includes(o)) o = o.up; return o ? L.indexOf(o) : -1 })
    const move = (m) => {
      const dx = m.clientX - x0, dy = m.clientY - y0
      if (!way) {
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return
        way = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'
        if (way === 'y' ? !h : !side || (one && dx < 0)) { way = ''; return end() }
        try { this.stage.setPointerCapture(e.pointerId) } catch { /* let go already */ }
        this.dragged = this.busy = true; this.stage.classList.add('grabbed')
        if (way === 'y') { from = m.clientY; off0 = h.s.x; h.held = true; h.roll = false; h.s.v = 0 } else {
          from = m.clientX; at = all.map((q) => q.x.x); off0 = r.off; this.src = i
          for (const q of one ? [p, { x: this.cam }] : all) { q.held = true; q.x.v = 0 }
          if (one) { this.cam.held = true; off0 = this.cam.x }
        }
      }
      const c = way === 'y' ? m.clientY : m.clientX
      d = c - from
      if (way === 'y') {
        const y = off0 + d
        h.s.x = y > h.h ? h.h + band(y - h.h, 90) : Math.max(0, y)
        h.box.classList.toggle('ready', off0 > h.h - 4 && d > 46) // let go now and it rolls up
      } else if (one) this.cam.x = Math.max((i - 1) * this.#W, Math.min(i * this.#W, off0 - d)) // the finger pulls the screen off
      else {
        const along = Math.max(0, Math.min(d, -off0)), more = d > 0 ? band(d - along, 160) : 0
        all.forEach((q, n) => { const j = owner[n]; if (j < 0) return; q.x.x = at[n] + (d < 0 ? (j >= i ? d : 0) : along + more * (j >= i ? 1 : 0.6 ** (i - j))) })
      }
      trail.push([m.timeStamp, c]); trail = trail.filter((t) => m.timeStamp - t[0] < 90)
      this.#paint()
    }
    const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); this.stage.classList.remove('grabbed'); this.busy = false }
    const up = () => {
      end()
      if (!way) return
      const a = trail[0], b = trail[trail.length - 1]
      const v = a && b && b[0] > a[0] ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0 // how fast it was going
      setTimeout(() => { this.dragged = false }, 60)
      if (way === 'y') {
        h.held = false; h.box.classList.remove('ready')
        if (off0 > h.h - 4 && d > 46) { h.roll = true; h.s.v = -900; return this.more(p.el, false) } // a tug on the blind: up it goes
        h.s.v = v
        return this.more(p.el, h.s.x + v * 0.15 > h.h * (off0 > h.h / 2 ? 0.75 : 0.35))
      }
      this.cam.held = false
      all.forEach((q, n) => { if (q.held) q.x.v = one || d > 0 || owner[n] >= i ? v : 0; q.held = false })
      if (one) {
        p.x.v = 0; this.cam.v = -v
        if ((off0 - this.cam.x + v * 0.18) / this.#W > 0.4) this.close(p.el); else this.#run()
      } else if (d < 0) {
        if ((at[all.indexOf(p)] - p.x.x - v * 0.18) / p.now > 0.3) this.close(p.el, v); else this.#run()
      } else if (r.tucked && d + v * 0.1 > 90) this.tuck(false) // pulled right, the first one comes out with it
      else { r.free = true; r.off = Math.max(this.#room(L), Math.min(0, off0 + d + v * 0.12)); this.#move() }
    }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
}
Panes.Spring = Spring
export { Panes }
