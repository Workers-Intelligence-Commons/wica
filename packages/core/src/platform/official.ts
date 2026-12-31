// The association's official instance (ADR 0015), which is the one Wica at this address: its texts,
// and its agreements with the providers of models, are not for a Wica someone else hosts.

import type { ConsentText, Instance } from '../consent/port.ts'
import {
  type LinkedBillingApp,
  workloadIdentityToken,
} from '../models/adapters/linked-billing/sign-in.ts'
import type { LinkedBillingSetting } from '../settings/port.ts'

const ADDRESS = 'https://api.wica.app'

/** The texts every account of the official instance accepts. */
const TEXTS: readonly ConsentText[] = []

/** What the Wica at `url` is. */
export const instanceAt = (url: string): Instance =>
  url === ADDRESS ? { kind: 'official', texts: TEXTS } : { kind: 'self-hosted' }

/**
 * The files where the identity provider of the official instance writes the client assertion of its
 * OAuth app and the identity token of its operator. They are read at each use, since they rotate.
 */
const ASSERTION_FILE = '/run/secrets/anthropic-client-assertion'
const IDENTITY_FILE = '/run/secrets/anthropic-identity-token'

/** The official instance's OAuth app for Anthropic's linked billing (ADR 0050), from its registration. */
export const linkedBillingApp =
  (options: {
    readonly readFile: (path: string) => Promise<string>
    readonly fetch: typeof fetch
    readonly now: () => Date
  }) =>
  ({ clientId, ...registration }: LinkedBillingSetting): LinkedBillingApp => {
    const read = (path: string) => async () => (await options.readFile(path)).trim()
    return {
      clientId,
      clientAssertion: read(ASSERTION_FILE),
      operatorToken: workloadIdentityToken(
        { identityToken: read(IDENTITY_FILE), ...registration },
        { fetch: options.fetch, now: options.now },
      ),
    }
  }
