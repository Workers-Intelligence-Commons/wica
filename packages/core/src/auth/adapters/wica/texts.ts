// The emails of Wica's own sign-in, in plain words for someone who may not have asked for them.

import type { Email } from '../../../email/port.ts'

const UNASKED = 'If you did not ask for this, ignore this email: nothing happens.'

const email = (to: string, subject: string, ...paragraphs: readonly string[]): Email => ({
  to,
  subject,
  text: `${paragraphs.join('\n\n')}\n`,
})

const lasting = (ms: number) => {
  const minutes = ms / 60_000
  return minutes < 120 ? `${minutes} minutes` : `${minutes / 60} hours`
}

export const enterEmail = (to: string, host: string, url: string, lastsMs: number): Email =>
  email(
    to,
    `Your link to enter ${host}`,
    `Open this link to enter ${host}:`,
    url,
    `It works once, during ${lasting(lastsMs)}. Give it to nobody: it lets anyone in as you.`,
    UNASKED,
  )

export const noAccountEmail = (to: string, host: string): Email =>
  email(
    to,
    `No account at ${host} for this address`,
    `Someone asked to enter ${host} with this address. No account there has confirmed it, and new accounts need an invitation.`,
    `If it was you, ask an administrator of ${host} to invite this address, or try the address you used there before.`,
    'If it was not you, ignore this email: nothing happens.',
  )

/** For an address someone typed as they made an account, before Wica sent emails. */
export const unconfirmedEmail = (to: string, host: string, url: string | null): Email =>
  email(
    to,
    `This address is not confirmed at ${host}`,
    `Someone asked to enter ${host} with this address. An account there uses it, but nobody confirmed yet that the address is theirs, so this email does not open that account.`,
    `If the account is yours, enter with your password, then confirm this address in your settings, under Profile. If you forgot the password, ask an administrator of ${host}.`,
    ...(url === null
      ? []
      : [`To make a new account with this address instead, open this link:`, url]),
    UNASKED,
  )

export const confirmEmail = (to: string, host: string, url: string, lastsMs: number): Email =>
  email(
    to,
    `Confirm this address for ${host}`,
    `Open this link, in the browser where you are signed in, to use this address at ${host}:`,
    url,
    `It works once, during ${lasting(lastsMs)}.`,
    UNASKED,
  )

export const takenEmail = (to: string, host: string): Email =>
  email(
    to,
    `This address already has an account at ${host}`,
    `Someone signed in at ${host} asked to use this address for their account, but another account there already has it, so nothing changed.`,
    'If both accounts are yours, enter the other one with this address and give it another address first.',
    'If it was not you, ignore this email: nothing happens.',
  )

export type Changed = 'password' | 'passkey' | 'email'

const CHANGED: Readonly<Record<Changed, string>> = {
  password: 'The password of your account was changed.',
  passkey: 'A passkey was added to your account.',
  email: 'The email address of your account was changed, and this one no longer opens it.',
}

export const changedEmail = (to: string, host: string, changed: Changed): Email =>
  email(
    to,
    `Your account at ${host} changed`,
    CHANGED[changed],
    `If it was you, there is nothing to do. If it was not, enter ${host}, look at what lets you in under Profile in your settings, and tell an administrator.`,
  )
