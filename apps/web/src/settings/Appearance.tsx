// How Wica looks for the person (the wica-interface skill, "Theme"): light or dark, which follows the
// system unless they choose, and the size of the text. Wica keeps both for every device.

import type { TextSize } from '@workers-intelligence-commons/wica-client'
import { SIZE, THEME, type ThemeChoice, useDisplay } from '../shell/display.ts'
import { Choice } from '../ui/kit.tsx'
import { Description } from './frame.tsx'

const THEMES: readonly { readonly value: ThemeChoice; readonly label: string }[] = [
  { value: 'system', label: 'As the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]
const SIZES: readonly { readonly value: TextSize; readonly label: string }[] = [
  { value: 'usual', label: 'Usual' },
  { value: 'large', label: 'Large' },
  { value: 'larger', label: 'Larger' },
  { value: 'largest', label: 'Largest' },
]

export function Appearance() {
  const [theme, setTheme] = useDisplay(THEME)
  const [size, setSize] = useDisplay(SIZE)
  return (
    <>
      <Description>
        Every device you sign in on follows what you choose here. Your Wicamarades can change it
        too, when you ask them.
      </Description>
      <Choice label="Size of the text" options={SIZES} value={size} onChange={setSize} />
      <Choice label="Theme" options={THEMES} value={theme} onChange={setTheme} />
    </>
  )
}
