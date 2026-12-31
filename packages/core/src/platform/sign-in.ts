// The way in that the variables of a server choose (ADR 0081), for the composition roots. Only the
// adapter chosen is loaded.

import { platformFetch } from './fetch.ts'
import { wicaBlind } from '../auth/blind.ts'
import { fail, ok } from '../result.ts'
import type { AuthStores, ScimSetting, SignIn, SsoNotes } from '../auth/port.ts'
import type { EmailSender } from '../email/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { InstanceSettings } from '../settings/port.ts'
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

/** Where what was seen of the SSO is kept: beside the settings, which every server reads. */
export const ssoNotes = (
  settings: Pick<InstanceSettings, 'current' | 'refresh' | 'change'>,
): SsoNotes => ({
  async read() {
    await settings.refresh()
    return settings.current().sso
  },
  async write(change) {
    const kept = await settings.change('sso', change)
    return kept.ok ? ok(undefined) : fail({ _tag: 'StorageUnavailable', cause: kept.failure })
  },
})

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
    readonly orgs: Pick<OrgStore, 'instanceAdmins'>
    /** Keep what this Wica saw of its SSO. */
    readonly settings: Pick<InstanceSettings, 'current' | 'refresh' | 'change'>
  },
): Promise<SignIn> {
  const { stores, secrets, now, wicaUrl, directory } = options
  const interfaceAddress = options.interfaceAddress === '' ? wicaUrl : options.interfaceAddress
  if (choice.way === 'sso') {
    const { ssoSignIn } = await import('../auth/adapters/sso/sign-in.ts')
    const { way: _, ...settings } = choice
    return ssoSignIn({
      settings,
      stores,
      secrets,
      now,
      wicaUrl,
      interfaceAddress,
      fetch: platformFetch,
      directory,
      administrators: () => options.orgs.instanceAdmins(),
      notes: ssoNotes(options.settings),
    })
  }
  const [{ wicaSignIn }, { scryptPasswords }] = await Promise.all([
    import('../auth/adapters/wica/sign-in.ts'),
    import('../auth/adapters/wica/node/passwords.ts'),
  ])
  return wicaSignIn({
    stores,
    now,
    interfaceAddress,
    email: options.email,
    passwords: scryptPasswords,
    blind: wicaBlind(secrets),
  })
}
