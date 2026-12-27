// The way in that the variables of a server choose (ADR 0081), for the composition roots. Only the
// adapter chosen is loaded.

import { wicaBlind } from '../auth/blind.ts'
import type { AuthStores, ScimSetting, SignIn } from '../auth/port.ts'
import type { EmailSender } from '../email/port.ts'
import type { Secrets } from '../secrets/port.ts'

/** What the variables say of the way in. */
export type SignInChoice =
  | { readonly way: 'wica' }
  | {
      readonly way: 'sso'
      readonly url: string
      readonly clientId: string
      readonly clientSecret: string
    }

export async function chosenSignIn(
  choice: SignInChoice,
  options: {
    readonly stores: AuthStores
    readonly secrets: Secrets
    readonly now: () => Date
    /** Wica's own address. */
    readonly wicaUrl: string
    /** The interface's address; `''` at the root of `wicaUrl`. */
    readonly interfaceAddress: string
    /** How emails leave now; `null` while an administrator set nothing. */
    readonly email: () => EmailSender | null
    /** What an administrator set of the directory of the SSO, read at each use. */
    readonly directory: () => ScimSetting | null
  },
): Promise<SignIn> {
  const { stores, secrets, now, wicaUrl, directory } = options
  if (choice.way === 'sso') {
    const { ssoSignIn } = await import('../auth/adapters/sso/sign-in.ts')
    const { way: _, ...settings } = choice
    return ssoSignIn({ settings, stores, secrets, now, wicaUrl, fetch, directory })
  }
  const [{ wicaSignIn }, { scryptPasswords }] = await Promise.all([
    import('../auth/adapters/wica/sign-in.ts'),
    import('../auth/adapters/wica/node/passwords.ts'),
  ])
  return wicaSignIn({
    stores,
    now,
    interfaceAddress: options.interfaceAddress === '' ? wicaUrl : options.interfaceAddress,
    email: options.email,
    passwords: scryptPasswords,
    blind: wicaBlind(secrets),
  })
}
