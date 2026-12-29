// How Wica looks and which language it speaks (the wica-interface skill, "Theme"): both follow the
// system, unless the person chooses here, the only place that sets them. Wica keeps the choices for
// every device.

import { useWords } from '../language/i18n.ts'
import { Choice, Stack } from '../ui/kit.tsx'
import { useTheme } from '../shell/theme.ts'
import { Description } from './frame.tsx'
import { Language } from './Language.tsx'

export function Appearance() {
  const t = useWords()
  const [theme, setTheme] = useTheme()
  return (
    <Stack>
      <Description>{t('settings:appearance')}</Description>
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
    </Stack>
  )
}
