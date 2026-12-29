// What the programs of a computer say to its person, in the language they read (ADR 0098). The machine
// writes its lines in English, which its files, its log and a script keep; each program puts them in
// the person's language where it shows them.

import {
  firstSpoken,
  type Language,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { reasonsIn } from '@workers-intelligence-commons/wica-client/texts'
import { lines, requests } from './fr.ts'

/**
 * The language of the terminal, as its locale names it, or English when Wica does not speak it. A
 * terminal of Windows names none, so there it is the one of the system.
 */
export function terminalLanguage(
  env: Readonly<Record<string, string | undefined>>,
  os: NodeJS.Platform = process.platform,
): Language {
  const locale = env['LC_ALL'] || env['LC_MESSAGES'] || env['LANG']
  if (!locale)
    return os === 'win32'
      ? firstSpoken([Intl.DateTimeFormat().resolvedOptions().locale])
      : SOURCE_LANGUAGE
  // A program for no language in particular asks for this one, whatever else is preferred.
  if (/^(C|POSIX)([.]|$)/.test(locale)) return SOURCE_LANGUAGE
  const wanted = [...(env['LANGUAGE'] ?? '').split(':'), locale]
  return firstSpoken(wanted.map((it) => it.replace(/[_.@].*$/s, '')))
}

const french = reasonsIn(lines)

/** A line of the machine or of these programs in `language`; one it does not know stays as it is. */
export const lineIn = (language: Language, line: string): string =>
  language === SOURCE_LANGUAGE ? line : french(line)

/**
 * What an agent asks of this computer, in `language`. Only the words of the machine change: a path,
 * a command or an address stays exactly as it was asked, since the person decides on it.
 */
export function requestIn(language: Language, summary: string): string {
  if (language === SOURCE_LANGUAGE) return summary
  const found = requests.find(([english]) => english.test(summary))
  return found === undefined ? summary : summary.replace(found[0], found[1])
}
