// The settings of the instance (ADR 0080), for the composition roots.
export { createInstanceSettings, DEFAULT_SETTINGS } from '../settings/settings.ts'
export type {
  InstanceSettings,
  ProxySetting,
  Seen,
  Settings,
  SettingStore,
} from '../settings/port.ts'
export type { InstancePlatform } from './instance.ts'
