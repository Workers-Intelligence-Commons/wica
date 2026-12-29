// The emails of Wica's own sign-in, each written with `say`, in the language of whoever gets it.

import type { Email } from '../../../email/port.ts'
import type { Say } from '../../../texts/texts.ts'

const email = (to: string, subject: string, ...paragraphs: readonly string[]): Email => ({
  to,
  subject,
  text: `${paragraphs.join('\n\n')}\n`,
})

const lasting = (say: Say, ms: number) => {
  const minutes = ms / 60_000
  return minutes < 120
    ? say('emails', 'minutes', { count: minutes })
    : say('emails', 'hours', { count: minutes / 60 })
}

export const enterEmail = (
  say: Say,
  to: string,
  host: string,
  url: string,
  lastsMs: number,
): Email =>
  email(
    to,
    say('emails', 'enterSubject', { host }),
    say('emails', 'enterOpen', { host }),
    url,
    say('emails', 'enterOnce', { lasting: lasting(say, lastsMs) }),
    say('emails', 'unasked'),
  )

export const noAccountEmail = (say: Say, to: string, host: string): Email =>
  email(
    to,
    say('emails', 'noAccountSubject', { host }),
    say('emails', 'noAccountAsked', { host }),
    say('emails', 'noAccountYou', { host }),
    say('emails', 'notYou'),
  )

/** For an address someone typed as they made an account, before Wica sent emails. */
export const unconfirmedEmail = (say: Say, to: string, host: string, url: string | null): Email =>
  email(
    to,
    say('emails', 'unconfirmedSubject', { host }),
    say('emails', 'unconfirmedAsked', { host }),
    say('emails', 'unconfirmedYours', { host }),
    ...(url === null ? [] : [say('emails', 'unconfirmedNew'), url]),
    say('emails', 'unasked'),
  )

export const confirmEmail = (
  say: Say,
  to: string,
  host: string,
  url: string,
  lastsMs: number,
): Email =>
  email(
    to,
    say('emails', 'confirmSubject', { host }),
    say('emails', 'confirmOpen', { host }),
    url,
    say('emails', 'confirmOnce', { lasting: lasting(say, lastsMs) }),
    say('emails', 'unasked'),
  )

export const takenEmail = (say: Say, to: string, host: string): Email =>
  email(
    to,
    say('emails', 'takenSubject', { host }),
    say('emails', 'takenAsked', { host }),
    say('emails', 'takenBoth'),
    say('emails', 'notYou'),
  )

export type Changed = 'password' | 'passkey' | 'email'

const CHANGED = {
  password: 'changedPassword',
  passkey: 'changedPasskey',
  email: 'changedEmail',
} as const

export const changedEmail = (say: Say, to: string, host: string, changed: Changed): Email =>
  email(
    to,
    say('emails', 'changedSubject', { host }),
    say('emails', CHANGED[changed]),
    say('emails', 'changedYou', { host }),
  )
