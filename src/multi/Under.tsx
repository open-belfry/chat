// The line under a place's name. In the app for all communities it says which one is on show and opens the choice (UI-117).
import type { ReactNode } from 'react'
import { NAME } from '../config'
import { HERE } from '../core/scope'
import { useCommunityName } from '../ui/community'
import { ChevronDownIcon } from '../ui/icons'
import { askChoice, calledHere, isAway, isStill, useMode } from './frame'

export function Under({ children }: { children?: ReactNode }) {
  const community = useCommunityName(NAME)
  useMode() // (drawn again when the loading ends)
  if (!HERE) return children ? <small>{children}</small> : null
  return <>{isAway() ? <span className="mu-off" role="status">offline</span> : isStill() && <i className="spinner small mu-still" role="status" aria-label="Loading" />}<small><button type="button" className="which" aria-haspopup="menu" onClick={(e) => askChoice(e.currentTarget)}>{calledHere() || community}<ChevronDownIcon /></button></small></>
}
