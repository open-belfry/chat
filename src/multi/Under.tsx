// The line under a place's name. In the app for all communities it says which one is on show and opens the choice (UI-117).
import type { ReactNode } from 'react'
import { NAME } from '../config'
import { HERE } from '../core/scope'
import { useCommunityName } from '../ui/community'
import { ChevronDownIcon } from '../ui/icons'
import { askChoice } from './frame'

export function Under({ children }: { children?: ReactNode }) {
  const community = useCommunityName(NAME)
  if (!HERE) return children ? <small>{children}</small> : null
  return <small><button type="button" className="which" aria-haspopup="menu" onClick={(e) => askChoice(e.currentTarget)}>{community}<ChevronDownIcon /></button></small>
}
