// Boards encrypted/signed-out, signed-out-laptop, -clear, -clear-other: an account that was signed out here from elsewhere is kept, closed
// (core/closed.ts), until the same account signs in or somebody clears it. Whoever has the computer sees this: how much waits, never to
// whom, and no name.
import { useState } from 'react'
import { closedHere } from '../core/accounts'
import { discardClosed } from '../core/closed'
import { Btn, Sheet } from './common'

/** Under the community's name, above Log in. */
export function KeptWords() {
  const c = closedHere()
  if (!c) return null
  return (
    <div role="status">
      <h3>You were signed out in this browser.</h3>
      <p className="hint">Your messages are kept here. They open again when you sign in with the same account.</p>
      {c.waits.length > 0 && <p className="hint">{c.waits.length === 1 ? '1 message hasn’t been sent yet.' : `${c.waits.length} messages haven’t been sent yet.`}</p>}
    </div>
  )
}
/** Last and quiet: the one step that destroys, asked once. */
export function KeptClear() {
  const c = closedHere()
  const [asking, setAsking] = useState(false)
  if (!c) return null
  return <>
    <button type="button" className="link kept-clear" onClick={() => setAsking(true)}>Clear everything here</button>
    {asking && <Sheet title="Clear everything here?" onClose={() => setAsking(false)}>
      <p>{c.only ? 'This is the only device with your messages. Clearing them can’t be undone.' : 'Your messages stay on your other devices.'}</p>
      <div className="row-btns two"><button type="button" className="btn ghost" onClick={() => setAsking(false)}>Cancel</button><Btn className="btn danger" onClick={() => discardClosed()}>Clear</Btn></div>
    </Sheet>}
  </>
}
