import { Hono } from 'hono'
import type { SignInContext, SignInMethod } from '../../port.ts'

// Signing in from a company's LDAP directory with a username and a password. The method asks a
// `Directory` to check them; `ldaptsDirectory` is the one that talks to an LDAP server.

/** A directory that checks a person's username and password. */
export interface Directory {
  /**
   * The person `username` names when `password` is theirs; `null` when the directory refuses
   * them. Throws when the directory cannot be reached.
   */
  verify(username: string, password: string): Promise<{ subject: string; name: string } | null>
}

export function ldapSignIn(options: {
  readonly id: string
  readonly label: string
  readonly directory: Directory
}): SignInMethod {
  return {
    id: options.id,
    label: options.label,
    // The company's directory decides who has an account (ADR 0036).
    directory: true,
    flow: 'password',
    routes(context: SignInContext) {
      // `POST start` with `{ username, password }`: 204 with the session cookie, or an error.
      return new Hono().post('/start', async (c) => {
        // Another site's form can post text/plain without a cookie, and sign the browser in to
        // the attacker's account; a JSON body needs a preflight such a page cannot pass.
        const type = c.req.header('content-type') ?? ''
        if (!type.toLowerCase().startsWith('application/json')) {
          return c.json({ error: 'InvalidRequest' }, 415)
        }
        const body = (await c.req.json().catch(() => ({}))) as {
          username?: unknown
          password?: unknown
        }
        const { username, password } = body
        // An empty password would be an anonymous bind, which many directories accept.
        if (
          typeof username !== 'string' ||
          typeof password !== 'string' ||
          !username ||
          !password
        ) {
          return c.json({ error: 'ProofRefused' }, 401)
        }
        let person: Awaited<ReturnType<Directory['verify']>>
        try {
          person = await options.directory.verify(username, password)
        } catch {
          return c.json({ error: 'DirectoryUnavailable' }, 503)
        }
        if (person === null) return c.json({ error: 'ProofRefused' }, 401)
        const completed = await context.complete(c.req.raw, person)
        if (!completed.ok) {
          const status = completed.failure._tag === 'StorageUnavailable' ? 503 : 409
          return c.json({ error: completed.failure._tag }, status)
        }
        for (const value of completed.value.setCookies)
          c.header('set-cookie', value, { append: true })
        return c.body(null, 204)
      })
    },
  }
}
