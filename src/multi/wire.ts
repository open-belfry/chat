// What a community's page and the app's shell say to each other (postMessage, the same origin only). Plain data: names, texts,
// times and addresses; never HTML, never a key, never a signature.
export type Tab = 'home' | 'calendar' | 'members' | 'dm' | 'town'
export const TABS: Tab[] = ['home', 'calendar', 'members', 'dm', 'town']
export interface Face { name: string; pic?: string; color?: string; /** a drawn one instead */ icon?: 'group' | 'todo' | 'people' | 'doc' | 'note' }
export interface Row { id: string; /** its address in the community's page */ to: string; title: string; line: string; face?: Face
  /** seconds: what the list is ordered by */ at?: number; n?: number; /** Today: which part */ part?: 'wait' | 'todo' | 'today' | 'new'
  /** Messages: who with */ kind?: 'direct' | 'groups' | 'agents'; /** Calendar: whole day */ allDay?: boolean }
export interface Feed { signedIn: boolean; /** nobody is, but what somebody had here is kept, closed (core/closed.ts) */ kept?: boolean; name: string; logo?: string; primary?: string; me?: Face; counts: Record<Tab, number>; dots: Record<Tab, boolean>; rows: Record<Tab, Row[]> }
/** page → shell */
export type Told = { /** the community accepts this app no more (app_off) */ t: 'off' } | { /** what would be lost by leaving: messages not sent, and whether earlier encrypted ones can be read nowhere else */ t: 'leaving'; waits: string[]; only: boolean } | { /** signed out here; TOLD: the community knows */ t: 'left'; told: boolean } | { /** it couldn't be: back in the list */ t: 'undone'; id: string } | { /** the page started (again): how is it on show? */ t: 'hello' } | { t: 'feed'; feed: Feed } | { t: 'at'; to: string; /** only a place is on show */ root: boolean } | { t: 'close' } | { t: 'choose'; x: number; y: number } | { t: 'typing'; on: boolean }
/** shell → page */
export type Asked = { t: 'show'; /** '' : its own places, whole; else that thing alone */ mode: 'whole' | 'part' | 'away'; to?: string; push?: boolean; /** the shell's list stands beside it */ beside?: boolean } | { t: 'make'; what: 'dm' | 'calendar' | 'town' | /** its own Sign out, with what it asks */ 'out' } | { /** belfry.json doesn't name this app just now: ask the belfry itself whether it still accepts it */ t: 'look' } | { /** what would be lost? (leaving) */ t: 'ask' } | { /** sign out, asked already (left) */ t: 'leave' } | { /** a to-do of mine is done */ t: 'done'; id: string }
