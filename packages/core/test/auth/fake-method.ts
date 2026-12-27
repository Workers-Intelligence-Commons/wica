import { Hono } from 'hono'
import type { SignInMethod } from '../../src/auth/port.ts'

/** A sign-in method that believes whoever posts `{ subject, name }` to `start`, for tests. */
export const trustingMethod = (id = 'trusting'): SignInMethod => ({
  id,
  label: 'Trusting',
  flow: 'password',
  routes: (context) =>
    new Hono().post('/start', async (c) => {
      const { subject, name } = (await c.req.json()) as { subject: string; name: string }
      const completed = await context.complete(c.req.raw, { subject, name })
      if (!completed.ok) return c.json({ error: completed.failure._tag }, 409)
      for (const value of completed.value.setCookies)
        c.header('set-cookie', value, { append: true })
      return c.json({ personId: completed.value.personId })
    }),
})

export const signInAs = (subject: string, id = 'trusting') =>
  new Request(`https://wica.test/auth/methods/${id}/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subject, name: subject }),
  })
