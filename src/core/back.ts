// What became of the messages that waited when an account closed here and was opened again (closed.ts): one line in Messages, until read.
const KEY = 'belfry-back'
export interface Back { sending: number; unsent: number; /** the conversation of the first that wasn't sent, else of the first that goes */ conv?: string }
export const backNow = (): Back | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Back | null } catch { return null } }
export const setBack = (b: Back) => { try { if (b.sending || b.unsent) localStorage.setItem(KEY, JSON.stringify(b)) } catch { /* private mode */ } }
export const clearBack = () => { try { localStorage.removeItem(KEY) } catch { /* private mode */ } }
