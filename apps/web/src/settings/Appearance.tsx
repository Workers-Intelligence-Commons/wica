// How Wica looks and speaks for the person (the wica-interface skill, "Theme"): light or dark and its
// language, which follow the system unless they choose, and the size of the text. Wica keeps all
// three for every device.

import { useWords } from '../language/i18n.ts'
import { SIZE, THEME, useDisplay } from '../shell/display.ts'
import { Choice } from '../ui/kit.tsx'
import { Description } from './frame.tsx'
import { Language } from './Language.tsx'

export function Appearance() {
  const t = useWords()
  const [theme, setTheme] = useDisplay(THEME)
  const [size, setSize] = useDisplay(SIZE)
  return (
    <>
      <Description>{t('settings:appearance')}</Description>
      <Choice
        label={t('settings:textSize')}
        options={[
          { value: 'usual', label: t('settings:usual') },
          { value: 'large', label: t('settings:large') },
          { value: 'larger', label: t('settings:larger') },
          { value: 'largest', label: t('settings:largest') },
        ]}
        value={size}
        onChange={setSize}
      />
      <Choice
        label={t('settings:theme')}
        options={[
          { value: 'system', label: t('settings:asTheSystem') },
          { value: 'light', label: t('settings:light') },
          { value: 'dark', label: t('settings:dark') },
        ]}
        value={theme}
        onChange={setTheme}
      />
      <Language />
    </>
  )
}
