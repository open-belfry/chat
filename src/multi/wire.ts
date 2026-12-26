// What a community's page and the app's shell say to each other (postMessage, the same origin only). Plain data: names, texts,
// times and addresses; never HTML, never a key, never a signature.
export type Tab = 'home' | 'calendar' | 'members' | 'dm' | 'town'
export const TABS: Tab[] = ['home', 'calendar', 'members', 'dm', 'town']
export interface Face { name: string; pic?: string; color?: string; /** a drawn one instead */ icon?: 'group' | 'todo' | 'people' | 'doc' | 'note' }
export interface Row { id: string; /** its address in the community's page */ to: string; title: string; line: string; face?: Face
  /** seconds: what the list is ordered by */ at?: number; n?: number; /** Today: which part */ part?: 'wait' | 'todo' | 'today' | 'new'
  /** Messages: who with */ kind?: 'direct' | 'groups' | 'agents'; /** Calendar: whole day */ allDay?: boolean }
export interface Feed { signedIn: boolean; name: string; logo?: string; primary?: string; me?: Face; counts: Record<Tab, number>; dots: Record<Tab, boolean>; rows: Record<Tab, Row[]> }
/** page → shell */
export type Told = { /** it couldn't be: back in the list */ t: 'undone'; id: string } | { /** the page started (again): how is it on show? */ t: 'hello' } | { t: 'feed'; feed: Feed } | { t: 'at'; to: string; /** only a place is on show */ root: boolean } | { t: 'close' } | { t: 'choose'; x: number; y: number } | { t: 'typing'; on: boolean }
/** shell → page */
export type Asked = { t: 'show'; /** '' : its own places, whole; else that thing alone */ mode: 'whole' | 'part' | 'away'; to?: string; push?: boolean; /** the shell's list stands beside it */ beside?: boolean } | { t: 'make'; what: 'dm' | 'calendar' | 'town' } | { /** a to-do of mine is done */ t: 'done'; id: string }
