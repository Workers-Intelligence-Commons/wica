// The settings of the instance as an administrator left them, for the tests of what they change.

import type { Secrets } from '../../src/secrets/port.ts'
import type { Settings, SettingStore } from '../../src/settings/port.ts'
import { createInstanceSettings, DEFAULT_SETTINGS } from '../../src/settings/settings.ts'

/** The live settings over `store`, once each one of `set` was saved. */
export async function savedSettings(
  store: SettingStore,
  secrets: Secrets | null,
  set: Partial<Settings>,
) {
  const settings = createInstanceSettings({ store, secrets, now: () => new Date() })
  for (const name of Object.keys(set) as (keyof Settings)[]) {
    const saved = await settings.change(name, () => set[name])
    if (!saved.ok) throw new Error(`the setting ${name} was not saved`)
  }
  return settings
}

/** Every provider offered, with these ways. */
export const waysOn = (ways: Settings['providers']['ways'] = []): Settings['providers'] => ({
  ...DEFAULT_SETTINGS.providers,
  ways,
})
