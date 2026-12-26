import { createRoot } from 'react-dom/client'
import '../styles.css'
import '../ui/panes/panes.css' // (the same order as in Panes.tsx)
import '../ui/panes/panes-app.css'
import './multi.css'
import { MultiShell } from './Shell'
import { watch } from './fresh'

document.documentElement.dataset.theme = 'belfry'
// the version is in this file, so a change in a community's page alone is a new version of the shell too
document.documentElement.dataset.version = __CHAT_VERSION__
createRoot(document.getElementById('root')!).render(<MultiShell />)
;(window as unknown as { __belfryStarted?: boolean }).__belfryStarted = true // boot.js: no fallback needed
watch()
