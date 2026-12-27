// Access to models in the public API (ADR 0008, 0022), mounted under `/api/models`: each route
// reaches the service that does what it asks (ADR 0056) and adds no rule. Two ask for no session,
// the address a provider sends the browser back to and how that sign-in ended: the sign-in's state
// proves them.

import {
  interfacePages,
  type ModelSignInEvent,
} from '@workers-intelligence-commons/wica-client/api'
import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv, refuse } from '../authz/port.ts'
import { type Input, Refusal, type ServiceEntry } from '../services/port.ts'
import type { ModelAccess } from './port.ts'

export type ModelRoutesOptions = {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
  readonly access: Pick<ModelAccess, 'callback' | 'signInBack'>
  /**
   * The interface's page the browser goes on to after a provider's sign-in, at the interface's
   * address; absent, `interfacePages.modelSignIn` on Wica's own origin.
   */
  readonly backPage?: string
}

/** How often a waiting sign-in stream sends a comment line, below every server's idle timeout. */
export const KEEP_ALIVE_MS = 5_000

/**
 * How long the address a provider sends the browser back to waits for the sign-in to end, so that
 * the page it leads to says at once whether it worked. Exchanging the code takes a few seconds.
 */
const CALLBACK_WAIT_MS = 15_000

/** The events of a sign-in as they come, until it ends or the browser goes away. */
function streamed(events: AsyncIterable<ModelSignInEvent>): Response {
  const encoder = new TextEncoder()
  // A sign-in waits silently while the person is on the provider's page, and servers close a
  // connection that stays quiet (Bun after 10 seconds), which would end the sign-in before the
  // browser comes back. A comment line keeps it open, and readers skip it.
  let beat: ReturnType<typeof setInterval> | undefined
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      beat = setInterval(() => controller.enqueue(encoder.encode(': waiting\n\n')), KEEP_ALIVE_MS)
      try {
        for await (const event of events)
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        controller.close()
      } finally {
        clearInterval(beat)
      }
    },
    cancel() {
      clearInterval(beat)
    },
  })
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
  })
}

export function modelRoutes(options: ModelRoutesOptions): Hono<AuthorizedEnv> {
  const { access } = options
  const { serve, reach } = options.entry
  const app = new Hono<AuthorizedEnv>()
  // The provider sends the browser back here. On a loopback address it may come without the
  // person's session, so these routes ask for none: the sign-in's whole state proves it. The
  // browser goes on to the interface's page, which asks how the sign-in ended.
  const backPage = options.backPage ?? interfacePages.modelSignIn
  app.get('/sign-ins/callback', async (c) => {
    const query = new URL(c.req.url).searchParams
    const state = query.get('state') ?? ''
    const given = await access.callback(query)
    if (given.ok) await access.signInBack(state, CALLBACK_WAIT_MS)
    return c.redirect(`${backPage}?state=${encodeURIComponent(state)}`, 303)
  })
  app.get('/sign-ins/back', async (c) => {
    const back = await access.signInBack(c.req.query('state') ?? '', 0)
    return back.ok
      ? c.json(back.value)
      : refuse(c, back.failure._tag === 'UnknownSignIn' ? 'UnknownSignIn' : 'StorageUnavailable')
  })
  app.use(authenticated(options.authenticator))
  app.get('/', serve('list_models'))
  app.get('/everyone', serve('list_everyones_models'))
  app.post('/sign-ins/:id/answer', serve('answer_model_sign_in'))

  /** The routes of one level of access, under `path`. */
  const level = (path: string, ownerOf: (sent: Input) => Input) => {
    // The address alone says whose access it is, whatever the body says.
    const as = ({ organization, owner: _owner, ...sent }: Input): Input => ({
      ...sent,
      owner: ownerOf({ organization }),
    })
    app.get(path, serve('list_model_access', 200, as))
    app.get(`${path}/default`, serve('read_default_model', 200, as))
    app.put(`${path}/default`, serve('set_default_model', 200, as))
    app.put(
      `${path}/:provider/key`,
      serve('connect_model_key', 200, (sent) => {
        // The other values a provider asks for come beside its key.
        const { env, ...rest } = as(sent)
        return { ...(typeof env === 'object' ? env : {}), ...rest }
      }),
    )
    app.delete(`${path}/:provider`, serve('disconnect_model', 200, as))
    app.post(`${path}/servers`, serve('add_model_server', 201, as))
    app.delete(`${path}/servers/:server`, serve('remove_model_server', 200, as))
    // The sign-in runs while this answer streams its events; the person's answers to its prompts
    // arrive through `/sign-ins/:id/answer`.
    app.post(
      `${path}/:provider/sign-in`,
      reach(
        'sign_in_to_model',
        (_c, result) =>
          result instanceof Refusal ? null : streamed(result as AsyncIterable<ModelSignInEvent>),
        as,
      ),
    )
  }
  level('/access/person', () => ({ kind: 'person' }))
  level('/access/organizations/:organization', ({ organization }) => ({
    kind: 'organization',
    id: organization,
  }))
  level('/access/instance', () => ({ kind: 'instance' }))
  return app
}
