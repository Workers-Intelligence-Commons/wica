import { passkey } from '@better-auth/passkey'
import { betterAuth, type BetterAuthOptions } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { magicLink } from 'better-auth/plugins/magic-link'
import { Hono } from 'hono'
import type { Email, EmailSender } from '../../../email/port.ts'
import { fail, ok } from '../../../result.ts'
import type { ProvedIdentity, SignInContext, SignInMethod } from '../../port.ts'

// Wica's own accounts, kept by Better Auth: a person proves themselves with a password, a link
// sent by email, or a passkey, as they choose. Better Auth keeps its users and their credentials;
// each Better Auth user is an identity of this method, whose subject is the user's id. Whenever
// Better Auth opens a session, the method finishes the sign-in with Wica.

/** The storage Better Auth uses: `postgresAccountsDatabase` or `sqliteAccountsDatabase`. */
export type AccountsDatabase = NonNullable<BetterAuthOptions['database']>

export const PASSWORD_LENGTH = { min: 10, max: 128 } as const

export type AccountsOptions = {
  readonly database: AccountsDatabase
  /** Wica's public address, from which the links in emails are made. */
  readonly wicaUrl: string
  /** Better Auth's own signing secret, at least 32 characters. */
  readonly secret: string
  /**
   * Sends the emails of the accounts: the confirmation of an address, a forgotten password and
   * the sign-in link (ADR 0021), read again at each request. While it is `null`, addresses are not
   * confirmed, a forgotten password stays lost and there is no sign-in link.
   */
  readonly email?: () => EmailSender | null
  /** The name passkeys show for Wica. */
  readonly relyingPartyName?: string
  readonly id?: string
  readonly label?: string
}

export function accountsSignIn(options: AccountsOptions): SignInMethod {
  const id = options.id ?? 'accounts'
  const basePath = `/auth/methods/${id}`
  const sender = () => options.email?.() ?? null
  // Better Auth learns of a failed send by a throw, and answers the request with its status.
  const sendEmail = async (email: Email) => {
    const sent = await sender()?.send(email)
    if (!sent?.ok)
      throw new APIError('SERVICE_UNAVAILABLE', { message: 'The email could not be sent.' })
  }

  /** Sets a password through Better Auth, once the routes built it. */
  let setThroughBetterAuth: ((subject: string, password: string) => Promise<boolean>) | null = null
  /** Erases a user through Better Auth, once the routes built it. */
  let forgetThroughBetterAuth: ((subject: string) => Promise<void>) | null = null

  return {
    id,
    label: options.label ?? 'Email and password',
    async setPassword(subject, password) {
      if (password.length < PASSWORD_LENGTH.min || password.length > PASSWORD_LENGTH.max)
        return fail({ _tag: 'InvalidPassword', ...PASSWORD_LENGTH })
      if (setThroughBetterAuth === null)
        return fail({ _tag: 'StorageUnavailable', cause: new Error('the routes are not built') })
      try {
        return ok(await setThroughBetterAuth(subject, password))
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async forget(subject) {
      if (forgetThroughBetterAuth === null)
        return fail({ _tag: 'StorageUnavailable', cause: new Error('the routes are not built') })
      try {
        await forgetThroughBetterAuth(subject)
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    flow: 'accounts',
    get emailLinks() {
      return sender() !== null
    },
    routes(context: SignInContext) {
      // The identity each request proved, from Better Auth's hook to the answer.
      const proved = new WeakMap<Request, ProvedIdentity>()

      /**
       * Better Auth as it is with an email sender, and without one. `confirms` is whether an address
       * is confirmed before a password signs in.
       */
      const built = (send: typeof sendEmail | null, confirms: boolean) =>
        betterAuth({
          database: options.database,
          secret: options.secret,
          baseURL: options.wicaUrl,
          basePath,
          logger: { level: 'error' },
          emailAndPassword: {
            enabled: true,
            minPasswordLength: PASSWORD_LENGTH.min,
            maxPasswordLength: PASSWORD_LENGTH.max,
            ...(send
              ? {
                  requireEmailVerification: confirms,
                  revokeSessionsOnPasswordReset: true,
                  // Wica's own sessions of the account end too: a reset may follow a theft.
                  onPasswordReset: async ({ user }) => {
                    const ended = await context.endSessions(user.id)
                    if (!ended.ok)
                      throw new APIError('SERVICE_UNAVAILABLE', {
                        message: 'The sessions of the account could not be ended.',
                      })
                  },
                  sendResetPassword: ({ user, url }) =>
                    send({
                      to: user.email,
                      subject: 'Reset your password',
                      text: `Choose a new password for your account at this address, within an hour:\n\n${url}\n\nIf you did not ask for it, ignore this email.`,
                    }),
                }
              : {}),
          },
          ...(send
            ? {
                emailVerification: {
                  sendOnSignUp: true,
                  // Signing in before confirming sends a new link, in case the first one was lost.
                  sendOnSignIn: true,
                  autoSignInAfterVerification: true,
                  sendVerificationEmail: ({ user, url }) =>
                    send({
                      to: user.email,
                      subject: 'Confirm your email address',
                      text: `Confirm the address of your account by opening this address:\n\n${url}`,
                    }),
                },
              }
            : {}),
          plugins: [
            passkey({
              rpName: options.relyingPartyName ?? 'Wica',
              schema: { passkey: { modelName: 'auth_passkeys' } },
            }),
            ...(send
              ? [
                  magicLink({
                    storeToken: 'hashed',
                    sendMagicLink: ({ email, url }) =>
                      send({
                        to: email,
                        subject: 'Your sign-in link',
                        text: `Sign in by opening this address, within five minutes:\n\n${url}\n\nIf you did not ask for it, ignore this email.`,
                      }),
                  }),
                ]
              : []),
          ],
          hooks: {
            // A new account needs the instance's sign-up rule to admit its address (ADR 0036), checked
            // before Better Auth creates its user, so that a refusal leaves no account behind.
            before: createAuthMiddleware(async (ctx) => {
              const creates =
                ctx.path === '/sign-up/email' ||
                (ctx.path === '/sign-in/magic-link' &&
                  typeof ctx.body?.email === 'string' &&
                  (await ctx.context.internalAdapter.findUserByEmail(ctx.body.email)) === null)
              if (!creates || typeof ctx.body?.email !== 'string') return
              const admitted = await context.admits(ctx.body.email)
              if (!admitted.ok)
                throw new APIError('SERVICE_UNAVAILABLE', {
                  message: 'The sign-up rule could not be read.',
                })
              if (!admitted.value)
                // Shaped as every refusal of Wica's API, so its client reads the reason.
                throw new APIError('FORBIDDEN', {
                  error: 'SignUpClosed',
                  message: 'This Wica creates accounts on invitation.',
                })
            }),
            after: createAuthMiddleware(async (ctx) => {
              const session = ctx.context.newSession
              if (session && ctx.request) {
                proved.set(ctx.request, {
                  subject: session.user.id,
                  name: session.user.name || session.user.email,
                  signUpAddress: session.user.email,
                  // Only an address its owner confirmed by email says who they are.
                  ...(session.user.emailVerified ? { email: session.user.email } : {}),
                })
              }
            }),
          },
          user: { modelName: 'auth_users' },
          session: { modelName: 'auth_sessions' },
          account: { modelName: 'auth_accounts' },
          verification: { modelName: 'auth_verifications' },
          telemetry: { enabled: false },
        })
      // Its options are fixed once it is built, so there is one for each, built at its first use.
      const instances = new Map<string, ReturnType<typeof built>>()
      const authNow = (confirms = true) => {
        const sends = sender() !== null
        const key = `${sends} ${confirms}`
        const auth = instances.get(key) ?? built(sends ? sendEmail : null, confirms)
        instances.set(key, auth)
        return auth
      }

      /**
       * Whether `request` signs in with the password of an account that already did, whose address
       * is not confirmed: it was made while no email was set (ADR 0080). Its password goes on proving
       * it, so that an email server that stops shuts nobody out.
       */
      const alreadyIn = async (request: Request): Promise<boolean> => {
        if (sender() === null || !new URL(request.url).pathname.endsWith('/sign-in/email'))
          return false
        const body = (await request
          .clone()
          .json()
          .catch(() => null)) as { email?: unknown } | null
        if (typeof body?.email !== 'string') return false
        const { internalAdapter } = await authNow().$context
        const found = await internalAdapter.findUserByEmail(body.email.toLowerCase())
        if (!found || found.user.emailVerified) return false
        const known = await context.knows(found.user.id)
        return known.ok && known.value
      }

      setThroughBetterAuth = async (subject, password) => {
        const kept = await authNow().$context
        const accounts = kept.internalAdapter
        if (!(await accounts.findUserById(subject))) return false
        const hash = await kept.password.hash(password)
        if (await accounts.findCredentialAccount(subject))
          await accounts.updatePassword(subject, hash)
        else
          await accounts.createAccount({
            userId: subject,
            providerId: 'credential',
            accountId: subject,
            password: hash,
          })
        // Whoever held the old password signs in no more.
        await accounts.deleteUserSessions(subject)
        return true
      }
      forgetThroughBetterAuth = async (subject) => {
        const kept = await authNow().$context
        // What names the user goes before the user, so a failure half way runs again.
        await kept.internalAdapter.deleteUserSessions(subject)
        await kept.internalAdapter.deleteAccounts(subject)
        await kept.adapter.deleteMany({
          model: 'passkey',
          where: [{ field: 'userId', value: subject }],
        })
        await kept.internalAdapter.deleteUser(subject)
      }
      return new Hono().all('/*', async (c) => {
        const request = c.req.raw
        const answer = await authNow(!(await alreadyIn(request))).handler(request)
        const identity = proved.get(request)
        if (identity === undefined) return answer
        const completed = await context.complete(request, identity)
        const headers = new Headers(answer.headers)
        if (!completed.ok) {
          // Better Auth's session stays out of Wica: its cookie goes.
          headers.delete('set-cookie')
          return Response.json(
            { error: completed.failure._tag },
            { status: completed.failure._tag === 'StorageUnavailable' ? 503 : 409, headers },
          )
        }
        for (const cookie of completed.value.setCookies) headers.append('set-cookie', cookie)
        return new Response(answer.body, { status: answer.status, headers })
      })
    },
  }
}
