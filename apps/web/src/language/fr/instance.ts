import type { instance as english } from '../en/instance.ts'
import type { Translated } from '../texts.ts'

export const instance: Translated<typeof english> = {}
