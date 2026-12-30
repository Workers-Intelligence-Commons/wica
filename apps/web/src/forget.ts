// Leaving this browser: signing out and deleting the account go through here, so that whoever uses
// the browser next finds nothing of the person, in none of its storages.

import {
  type KeptAnswers,
  storageReplicaStore,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { indexedDbStorage } from '@workers-intelligence-commons/wica-client/indexeddb'
import { forgetSecrets } from './conversation/form.ts'
import { pathOf } from './navigation.ts'
import { endHere, removeWorker } from './notifications/device.ts'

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

/** How long the notifications have to end, even if Wica is slow to say so. */
const END_MS = 3000
/** Every key Wica writes begins with this, so a new one is forgotten without being named here. */
const OURS = 'wica'
/** Written then removed as the person leaves, which tells the other tabs. */
const LEFT = 'wica:left'

function forgetStored() {
  for (const storageOf of [() => localStorage, () => sessionStorage])
    try {
      const storage = storageOf()
      for (const key of Object.keys(storage)) if (key.startsWith(OURS)) storage.removeItem(key)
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
  await removeWorker().catch(() => undefined)
}

/** Forgets the person here, and opens the sign-in page. */
async function clear() {
  await forgetHere()
  location.assign(pathOf({ page: 'sign-in', error: null }))
}

/**
 * Ends the person's session in this browser, unless the deletion of the account ended it already,
 * and forgets everything of them here.
 */
export async function leave(client: WicaClient) {
  const late = new Promise((done) => setTimeout(done, END_MS))
  await Promise.race([endHere(client), late]).catch(() => undefined)
  await client.signOut().catch(() => undefined)
  try {
    localStorage.setItem(LEFT, 'true')
  } catch {
    // Without a storage, the other tabs find out at their next request.
  }
  await clear()
}

const heard = ({ key, newValue }: StorageEvent) => {
  if (key === LEFT && newValue !== null) void clear()
}

/** Has this tab forget the person too once they leave in another one, until the returned call. */
export function followLeaving(): () => void {
  window.addEventListener('storage', heard)
  return () => window.removeEventListener('storage', heard)
}
