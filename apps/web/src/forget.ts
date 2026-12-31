// Leaving this browser: signing out and deleting the account go through here, so that whoever uses
// the browser next finds nothing of the person, in none of its storages.

import {
  type KeptAnswers,
  type Session,
  storageReplicaStore,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { apiPaths } from '@workers-intelligence-commons/wica-client/api'
import { indexedDbStorage } from '@workers-intelligence-commons/wica-client/indexeddb'
import { forgetSecrets } from './conversation/form.ts'
import { pathOf } from './navigation.ts'
import { endHere, quietWorker } from './notifications/device.ts'
import { serverAddress, withCookies } from './server.ts'

/**
 * The device's copy of the streams, from which a reloaded page resumes and which stays readable
 * offline (ADR 0011).
 */
export const replicas =
  typeof indexedDB === 'undefined' ? null : storageReplicaStore(indexedDbStorage('wica'))

const answerKey = (name: string) => `wica:answer:${name}`

/** Who the person is, for a page that opens without a network (ADR 0105). */
export const keptAnswers: KeptAnswers = {
  read(name) {
    try {
      return JSON.parse(localStorage.getItem(answerKey(name)) ?? 'null') as unknown
    } catch {
      return null
    }
  },
  write(name, answer) {
    try {
      if (answer === null) localStorage.removeItem(answerKey(name))
      else localStorage.setItem(answerKey(name), JSON.stringify(answer))
    } catch {
      // Without a storage, the page opens only once Wica answers.
    }
  },
}

/** How long Wica has to end the notifications, then the session, before the page leaves anyway. */
const END_MS = 3000
/** Every key Wica writes begins with this, so a new one is forgotten without being named here. */
const OURS = 'wica'
/** Written then removed as the person leaves, which tells the other tabs. */
const LEFT = 'wica:left'
/** The session a sign-out still has to end, the one key that stays as the person leaves. */
const OWED = 'wica:owed-sign-out'

type Owed = { readonly personId: string; readonly signedInAt: string }

function readOwed(): Owed | null {
  try {
    return typeof localStorage === 'undefined'
      ? null
      : (JSON.parse(localStorage.getItem(OWED) ?? 'null') as Owed | null)
  } catch {
    return null
  }
}

/** Read as the page opens: the page the person leaves still ends what is theirs as them. */
let owed = readOwed()
let settling: Promise<void> | null = null

/** Whether someone signed out here and Wica does not know it yet (ADR 0105). */
export const owesSignOut = () => owed !== null

/** Ends the session a sign-out is owed for, and no other; it fails as long as Wica did not. */
async function settle({ personId, signedInAt }: Owed) {
  const path = apiPaths.sessionOf(personId, signedInAt)
  const ended = await withCookies(new Request(`${serverAddress()}${path}`, { method: 'DELETE' }))
  if (!ended.ok) throw new Error(`the sign-out did not reach Wica: ${ended.status}`)
  localStorage.removeItem(OWED)
  owed = null
}

/**
 * Sends a request of the page, once the session of whoever signed out here is ended: until then
 * nothing is read with it, and nobody signs in over it.
 */
export async function sendSettled(request: Request): Promise<Response> {
  if (owed !== null) await (settling ??= settle(owed).finally(() => (settling = null)))
  return withCookies(request)
}

function forgetStored() {
  for (const storageOf of [() => localStorage, () => sessionStorage])
    try {
      const storage = storageOf()
      for (const key of Object.keys(storage))
        if (key.startsWith(OURS) && key !== OWED) storage.removeItem(key)
    } catch {
      // A browser that refuses its storage kept nothing there.
    }
}

/** Forgets the person in this tab and in what the browser keeps. */
export async function forgetHere() {
  // What the page writes as it closes, such as the words of a field, goes too.
  window.addEventListener('pagehide', forgetStored)
  document.addEventListener('visibilitychange', forgetStored)
  forgetStored()
  forgetSecrets()
  await replicas?.forgetAll().catch(() => undefined)
  await quietWorker().catch(() => undefined)
}

/** Forgets the person here, and opens the sign-in page. */
async function clear() {
  await forgetHere()
  location.assign(pathOf({ page: 'sign-in', error: null }))
}

const inTime = (work: Promise<unknown>) =>
  Promise.race([work, new Promise((done) => setTimeout(done, END_MS))]).catch(() => undefined)

/** Writes down that the session of the person has to end; `null` when this browser cannot. */
function owe(): Owed | null {
  const session = keptAnswers.read('session') as Session | null
  if (session?.kind !== 'person' || session.signedInAt === undefined) return null
  const { personId, signedInAt } = session
  try {
    localStorage.setItem(OWED, JSON.stringify({ personId, signedInAt }))
    return { personId, signedInAt }
  } catch {
    return null
  }
}

async function depart(client: WicaClient) {
  const isReached = client.connection.status() !== 'lost'
  const debt = owe()
  await inTime(endHere(isReached ? client : null))
  // Without a mark, nothing would end the session later, so the page waits for the answer.
  if (debt === null) await client.signOut().catch(() => undefined)
  else if (isReached) await inTime(settle(debt))
  try {
    localStorage.setItem(LEFT, 'true')
  } catch {
    // Without a storage, the other tabs find out at their next request.
  }
  await clear()
}

let leaving: Promise<void> | null = null

/**
 * Forgets everything of the person here and ends their session in this browser, unless the deletion
 * of the account ended it already. When Wica is out of reach, the device forgets at once and the
 * session ends as soon as Wica answers a page opened here (ADR 0105).
 */
export const leave = (client: WicaClient): Promise<void> => (leaving ??= depart(client))

const heard = ({ key, newValue }: StorageEvent) => {
  if (key === LEFT && newValue !== null) void clear()
}

/** Has this tab forget the person too once they leave in another one, until the returned call. */
export function followLeaving(): () => void {
  window.addEventListener('storage', heard)
  return () => window.removeEventListener('storage', heard)
}
