// A program of the person reads by the API what the person reads in Wica (ADR 0056): every route,
// walked from the routes themselves, so a new one is held too.

import { expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { SERVED } from '../../src/services/http.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { whole } from '../fixtures/whole-wica.ts'
import { accountIn } from '../fixtures/unzip.ts'

test('every read route answers an API key as it answers the interface', async () => {
  const t = await whole()
  const key = (await t.wica.services.byPerson(asPerson('ada'), 'create_api_key', {
    name: 'Script',
    unasked: 'allow',
  })) as { token: string }
  const bearer = { authorization: `Bearer ${key.token}` }
  const cookie = await signedIn(t.ports.auth, 'ada')
  const named: Record<string, string> = {
    agent: t.agent,
    conversation: t.agent,
    organization: 'acme',
  }
  const read: string[] = []
  for (const { method, path, handler } of t.wica.app.routes) {
    const service = (handler as { [SERVED]?: string })[SERVED]
    // What only the person does, such as the last step of a sign-in, has no answer for a program.
    if (service === undefined || t.wica.services.all.get(service)?.kind === 'answer') continue
    const address = path.replaceAll(/:([a-z]+)/giu, (_, name: string) => named[name] ?? 'x')
    if (method === 'GET') {
      const [asProgram, asPage] = await Promise.all(
        [bearer, cookie].map(async (headers) => {
          const answer = await t.wica.app.request(address, { headers })
          // A program is given the path of an address of Wica, as an agent is.
          // The moment of the question, and that of the sign-in, which a key has not.
          const file = answer.headers.get('content-type') === 'application/zip'
          const text = file ? JSON.stringify(await accountIn(answer)) : await answer.text()
          const said = text
            .replaceAll('http://localhost/', '/')
            // The browser that asks is another one for a key.
            .replace(/"browsers":\[[^\]]*\]/gu, '')
            .replace(/"(signedInAt|exportedAt)":[^,]+/gu, '')
          return [path, answer.status, said] as const
        }),
      )
      expect(asProgram).toEqual(asPage as NonNullable<typeof asPage>)
      read.push(service)
    } else {
      // What the address names is never taken for a field the program should leave out.
      const answer = await t.wica.app.request(address, {
        method,
        headers: { ...bearer, 'content-type': 'application/json' },
        body: '{}',
      })
      expect([method, path, await answer.text()]).not.toEqual([
        method,
        path,
        expect.stringMatching(/takes no field/u),
      ])
    }
  }
  expect(read).toContain('read_permissions')
  await t.settle()
  await t.close()
})
