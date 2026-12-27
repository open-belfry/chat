export interface PaneSize { width?: number; min?: number; max?: number; grow?: boolean }
export interface PaneStep { key: string; size?: PaneSize }
export interface PanesOptions {
  /** lies over the panes' left end */ menu?: HTMLElement | null
  menuW?: { wide?: number; narrow?: number }; folded?: boolean
  /** narrower than this: one pane at a time, as a phone app */ oneBelow?: number
  /** what a pane is taken by */ bar?: string
  peek?: number; /** how many wait underneath, on one stack */ deep?: number
  feel?: { speed?: number; bounce?: number; slow?: number }
  on?: { change?: () => void; closed?: (el: HTMLElement) => void; place?: (key: string | null) => void; sized?: (el: HTMLElement, w: number) => void; resize?: () => void; /** nothing moves any more */ rest?: () => void; /** a pane shows at least half its width now, or no longer */ covers?: () => void }
}
export function paneReads(stage: number, x: number, w: number, over: number): boolean
export class Panes {
  constructor(stage: HTMLElement, opts?: PanesOptions)
  readonly keys: string[]; readonly last: HTMLElement | null; readonly one: boolean; folded: boolean
  readonly list: { key: string; el: HTMLElement; tucked: boolean }[]
  keysTo(el: Element): string[]
  has(key: string): boolean
  isPlace(key: string): boolean
  to(steps: PaneStep[], make: (step: PaneStep) => HTMLElement, o?: { back?: boolean }): void
  go(key: string, build: () => HTMLElement, size?: PaneSize): void
  open(el: HTMLElement, o?: PaneSize & { key?: string; after?: HTMLElement | null; focus?: boolean }): void
  close(el?: HTMLElement | null): void
  show(el: HTMLElement): void
  /** el is the pane of key from now on: the same page under another address */ rename(el: HTMLElement, key: string): void
  fold(on: boolean): void
  tuck(on: boolean): void
  clear(): void
  destroy(): void
}
