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
import { Microphone } from './Microphone.tsx'
import { Settings } from './Settings.tsx'
import { speak } from '../language.ts'
import { application } from './application.ts'
import { ListWords } from './words.tsx'

/** How long a window that just came in front of the person takes no press. */
const FRESH_MS = 700

/**
 * A press meant for what was on the screen never acts on what has just taken its place: a page of a
 * Wica chooses when the settings come, and an agent when a question does.
 */
function guardPresses() {
  let until = 0
  const { classList } = document.documentElement
  const shown = () => {
    until = performance.now() + FRESH_MS
    classList.add('fresh')
    setTimeout(() => {
      if (performance.now() >= until) classList.remove('fresh')
    }, FRESH_MS + 10)
  }
  for (const type of ['click', 'keydown', 'keyup', 'pointerdown', 'mousedown'] as const)
    window.addEventListener(
      type,
      (event) => {
        if (performance.now() >= until) return
        event.preventDefault()
        event.stopImmediatePropagation()
      },
      { capture: true },
    )
  shown()
  application.shown(shown)
}
guardPresses()

function Page() {
  const [state, setState] = useState<AppState | null>(null)
  useEffect(() => {
    const show = (now: AppState) => {
      speak(now.language)
      document.documentElement.lang = now.language
      setState(now)
    }
    application.changed(show)
    void application.state().then(show)
  }, [])
  if (state === null) return null
  const pages: Readonly<Record<string, () => ReactNode>> = {
    '/choose': () => <Choose state={state} />,
    '/settings': () => <Settings state={state} />,
    '/question': () => <Asked question={state.question} />,
    '/microphone': () => <Microphone microphone={state.microphone} />,
    '/quit': () => <Quit chosen={state.chosen} />,
  }
  return <ListWords>{pages[location.pathname]?.()}</ListWords>
}

const root = document.getElementById('root')
if (root !== null) createRoot(root).render(<Page />)
