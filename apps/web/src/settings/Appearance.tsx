// How Wica looks on this screen (the wica-interface skill, "Theme"): it follows the system, unless
// the person chooses light or dark here, the only place that sets it. Wica keeps the choice for every device.

import { Choice } from '../ui/kit.tsx'
import { type ThemeChoice, useTheme } from '../shell/theme.ts'
import { Description } from './frame.tsx'

export const THEMES: readonly { readonly value: ThemeChoice; readonly label: string }[] = [
  { value: 'system', label: 'As the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export function Appearance() {
  const [theme, setTheme] = useTheme()
  return (
    <>
      <Description>
        Wica is light or dark as your system is, unless you choose here. Every device you sign in on
        follows your choice.
      </Description>
      <Choice label="Theme" options={THEMES} value={theme} onChange={setTheme} />
    </>
  )
}
