import { numbers } from '../language/format.ts'
import { say } from '../language/i18n.ts'

const whole = numbers({ maximumFractionDigits: 0 })
const oneDecimal = numbers({ minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** The size of a file, as a person reads it in the language shown. */
export const sizeWords = (bytes: number) =>
  bytes < 1_000_000
    ? say('common:kilobytes', { size: whole(Math.max(1, Math.round(bytes / 1000))) })
    : say('common:megabytes', { size: oneDecimal(bytes / 1e6) })
