import { createRoot } from 'react-dom/client'
import '../styles.css'
import '../ui/panes/panes.css' // (the same order as in Panes.tsx)
import '../ui/panes/panes-app.css'
import './multi.css'
import { MultiShell } from './Shell'

document.documentElement.dataset.theme = 'belfry'
createRoot(document.getElementById('root')!).render(<MultiShell />)
;(window as unknown as { __belfryStarted?: boolean }).__belfryStarted = true // boot.js: no fallback needed
