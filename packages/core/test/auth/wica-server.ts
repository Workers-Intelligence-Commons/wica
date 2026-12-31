// A server that lets people in itself, whose clock, emails and network the tests move.

import type { AuthServicesOptions } from '../../src/auth/services.ts'
import { expect } from 'bun:test'
import type { ApiError } from '@workers-intelligence-commons/wica-client/api'
import { blindWith } from '../../src/auth/blind.ts'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import { wicaSignIn } from '../../src/auth/adapters/wica/sign-in.ts'
import type { PasswordHasher, SignIn } from '../../src/auth/port.ts'
import type { Email } from '../../src/email/port.ts'
import { fail, ok } from '../../src/result.ts'
import { browserOf, testWica, WICA } from './harness.ts'
import { SoftDevice } from './soft-passkey.ts'

export const GOOD = 'paper boats on a river'
export const OTHER = 'lanterns over the harbour'
export const MINUTE = 60_000

/** Checks nothing slowly, for a test that tries many passwords and measures no time. */
const QUICK: PasswordHasher = {
  hash: async (password) => `quick ${password}`,
  verify: async (password, hashes) => hashes.map((hash) => hash === `quick ${password}`),
  outdated: () => false,
}

/** A server whose clock the test moves, and whose emails it reads. */
export async function open(
  options: {
    emails?: boolean
    signUp?: 'open' | 'invitation'
    quick?: boolean
    /** Checks the passwords in its own way. */
    passwords?: PasswordHasher
    notified?: AuthServicesOptions['notified']
  } = {},
) {
  let at = new Date('2026-12-20T10:00:00Z').getTime()
  const sent: Email[] = []
  const state = {
    emails: options.emails ?? true,
    down: false,
    /** How long an email takes to leave, in milliseconds. */
    takes: 0,
    leaving: 0,
    /** The most emails that were leaving at the same moment. */
    most: 0,
  }
  const sender = {
    check: async () =>
      state.down ? fail({ _tag: 'EmailUnavailable', cause: 'down' } as const) : ok(undefined),
    send: async (email: Email) => {
      if (state.down) return fail({ _tag: 'EmailUnavailable', cause: 'down' } as const)
      state.most = Math.max(state.most, ++state.leaving)
      if (state.takes > 0) await Bun.sleep(state.takes)
      state.leaving--
      sent.push(email)
      return ok(undefined)
    },
  }
  const now = () => new Date(at)
  let signIn: SignIn | null = null
  const t = await testWica(
    (stores) =>
      (signIn = wicaSignIn({
        stores,
        now,
        interfaceAddress: WICA,
        email: () => (state.emails ? (sender as never) : null),
        passwords: options.passwords ?? (options.quick ? QUICK : scryptPasswords),
        blind: blindWith('test'),
      })),
    now,
    {
      ...(options.signUp ? { signUp: options.signUp } : {}),
      ...(options.notified ? { notified: options.notified } : {}),
      clientAddress: (request) => request.headers.get('x-from') ?? undefined,
    },
  )
  const browser = () => browserOf({ 'wica.test': t.fetch })
  type Tab = ReturnType<typeof browser>
  /** Sends a step of signing in, from the network address `from`. */
  const post = (tab: Tab, step: string, body: unknown = {}, from?: string) =>
    tab.fetch(
      new Request(`${WICA}/auth/wica/${step}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(from ? { 'x-from': from } : {}) },
        body: JSON.stringify(body),
      }),
    )
  /** The token of the link in the last email to `to`, once it left. */
  const linkTo = async (to: string) => {
    for (let i = 0; i < 200 && !sent.some((it) => it.to === to); i++) await Bun.sleep(5)
    const email = sent.findLast((it) => it.to === to)
    return /\/enter#(\S+)/u.exec(email?.text ?? '')?.[1] ?? null
  }
  const byLink = async (tab: Tab, email: string, name?: string) => {
    at += MINUTE
    sent.length = 0
    expect((await post(tab, 'link', { email })).status).toBe(202)
    const token = await linkTo(email)
    if (token === null) throw new Error(`no link went to ${email}`)
    return post(tab, 'link/enter', { token, name })
  }
  const passkey = async (tab: Tab, device: SoftDevice, name = 'Laptop') => {
    const asked = await post(tab, 'passkey/new')
    if (asked.status !== 200) return asked
    return post(tab, 'passkey/add', { response: device.create(await asked.json()), name })
  }
  const byPasskey = async (
    tab: Tab,
    device: SoftDevice,
    change?: Parameters<SoftDevice['get']>[1],
  ) => {
    const asked = await (await post(tab, 'passkey/options')).json()
    return post(tab, 'passkey/enter', { response: device.get(asked, change) })
  }
  return {
    ...t,
    sent,
    state,
    browser,
    post,
    linkTo,
    byLink,
    passkey,
    byPasskey,
    who: t.wica.personOf,
    /** Since when newcomers got no email for want of any left, as the administrators read it. */
    turnedAway: async () => {
      const since = await signIn?.turnedAway?.()
      return since?.ok ? since.value : undefined
    },
    later: (ms: number) => void (at += ms),
  }
}
export type Open = Awaited<ReturnType<typeof open>>

export const tag = async (response: Response) => ((await response.json()) as ApiError).error
export const account = (email: string, name: string, password = GOOD) => ({ email, name, password })
