// The application's own pages. Each window opens one of them, by its address.

import '@workers-intelligence-commons/tokens/tokens.css'
import '@workers-intelligence-commons/components/styles.css'
import './pages.css'
import { type ReactNode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { AppState } from '../bridge.ts'
import { Choose } from './Choose.tsx'
import { Quit } from './Quit.tsx'
import { Asked } from './Asked.tsx'
import { Settings } from './Settings.tsx'
import { application } from './application.ts'

function Page() {
  const [state, setState] = useState<AppState | null>(null)
  useEffect(() => {
    application.changed(setState)
    void application.state().then(setState)
  }, [])
  if (state === null) return null
  const pages: Readonly<Record<string, () => ReactNode>> = {
    '/choose': () => <Choose state={state} />,
    '/settings': () => <Settings state={state} />,
    '/question': () => <Asked question={state.question} />,
    '/quit': () => <Quit chosen={state.chosen} />,
  }
  return pages[location.pathname]?.() ?? null
}

const root = document.getElementById('root')
if (root !== null) createRoot(root).render(<Page />)
