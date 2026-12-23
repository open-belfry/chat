// SRV-142 (server docs/agents.md "Description, picture and instructions"): for an agent that runs
// elsewhere, its member keeps a description, a picture and its instructions at the belfry.
//  - POST /agents {"pubkey", "description"?, "picture"?}: null clears; the picture is on our own Blossom.
//  - GET / POST /agents/<hex>/instructions: {"instructions", "updated_at", "max", "may_edit"}; only its
//    member writes, the stewards read. 409 run_here: an agent the belfry runs keeps its own page.
// The instructions are never kept on the device: in memory for this page's life (a draft too, so leaving
// the editor doesn't lose it), and the call log says only that they were saved, never their words.
import { BELFRY } from '../config'
import { addTrace } from './conn'
import { setAgentCare, takeAgentCare } from './access'
import { signedFetch, uploadBlob } from './sync'

export const DESC_MAX = 500
export const INSTR_MAX = 20000
export type Instructions = { text: string; at: number | null; max: number; mayEdit: boolean }

export class CareFailed extends Error {}
const WORDS: Record<string, string> = {
  not_owner: 'Only its member can change this agent.',
  not_member: 'Only members can change an agent.',
  unknown: 'This agent isn’t here any more.',
  run_here: 'The belfry runs this agent: change it on its own page.',
  invalid_description: `One paragraph of up to ${DESC_MAX} characters.`,
  invalid_picture: 'That picture couldn’t be used. Try another one.',
  too_long: `Up to ${INSTR_MAX.toLocaleString('en')} characters.`,
}
export const SAVE_FAILED = 'Couldn’t save. Your text is still here. Check the connection and try Save again.'
export const failWords = (e: unknown) => (e instanceof CareFailed && e.message ? e.message : SAVE_FAILED)

async function call(path: string, method: string, body?: unknown): Promise<{ status: number; j: Record<string, unknown> }> {
  let res: Response
  try { res = await signedFetch(`${BELFRY.api}${path}`, method, body) } catch { throw new CareFailed('') }
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, j }
}

/** One paragraph, as the belfry keeps it (line breaks and runs of spaces become one space). */
export const oneParagraph = (s: string) => s.replace(/\s+/g, ' ')

/** Its description and / or picture (null clears); the answer's kept values are shown at once. */
export async function saveAgentCare(pk: string, v: { description?: string | null; picture?: string | null }) {
  const { status, j } = await call('/agents', 'POST', { pubkey: pk, ...v })
  if (status < 200 || status >= 300) throw new CareFailed(WORDS[String(j.error ?? '')] ?? '')
  const kept: { description?: string | null; picture?: string | null } = {}
  if ('description' in v) kept.description = typeof j.description === 'string' ? j.description : null
  if ('picture' in v) kept.picture = typeof j.picture === 'string' ? j.picture : v.picture ?? null
  setAgentCare(pk, kept)
}

/** A new picture: to our own Blossom first (small), then its address to the belfry. */
export async function setAgentPicture(pk: string, f: File) {
  let url: string
  try { url = await uploadBlob(f, 512) } catch { throw new CareFailed('The picture didn’t upload. Check the connection and try again.') }
  await saveAgentCare(pk, { picture: url })
}

/** What the belfry says of one agent (whois): its description and picture, once per page life. */
const asked = new Set<string>()
export async function loadAgentCare(pk: string) {
  if (asked.has(pk)) return
  asked.add(pk)
  try {
    const { status, j } = await call('/whois', 'POST', { pubkeys: [pk] })
    if (status === 200) takeAgentCare(j, [pk]); else asked.delete(pk)
  } catch { asked.delete(pk) }
}

// ---- instructions: in memory only --------------------------------------------------------------
const cache = new Map<string, Instructions>()
const drafts = new Map<string, string>()
export const cachedInstructions = (pk: string) => cache.get(pk)
export const draftOf = (pk: string) => drafts.get(pk)
export const setDraft = (pk: string, text: string | undefined) => { if (text === undefined) drafts.delete(pk); else drafts.set(pk, text) }

/** 'here': an agent the belfry runs (its own prompt page); 'none': not mine to read (or gone). */
export async function getInstructions(pk: string): Promise<Instructions | 'here' | 'none'> {
  const { status, j } = await call(`/agents/${pk}/instructions`, 'GET')
  if (status === 409 && j.error === 'run_here') return 'here'
  if (status === 403 || status === 404 || status === 409) return 'none'
  if (status !== 200) throw new CareFailed('')
  const out: Instructions = {
    text: typeof j.instructions === 'string' ? j.instructions : '',
    at: typeof j.updated_at === 'number' ? j.updated_at : null,
    max: typeof j.max === 'number' && j.max > 0 ? j.max : INSTR_MAX,
    mayEdit: j.may_edit === true,
  }
  cache.set(pk, out)
  return out
}

export async function saveInstructions(pk: string, text: string): Promise<Instructions> {
  const t = text.trim()
  const { status, j } = await call(`/agents/${pk}/instructions`, 'POST', { instructions: t || null })
  // the call log: that they were saved (or the error's code), never the words
  addTrace({ at: Date.now(), what: 'agent instructions', steps: [], ms: 0, result: status === 200 ? 'saved' : String(j.error ?? status), tries: 1 })
  if (status !== 200) throw new CareFailed(WORDS[String(j.error ?? '')] ?? '')
  const prev = cache.get(pk)
  const out: Instructions = { text: t, at: typeof j.updated_at === 'number' ? j.updated_at : Math.floor(Date.now() / 1000), max: prev?.max ?? INSTR_MAX, mayEdit: true }
  cache.set(pk, out)
  drafts.delete(pk)
  return out
}
