import type {
  AccountView,
  AdminAccountView,
  ApiKeyView,
  CandidateView,
  ClientFailure,
  ClientResult,
  ConnectorClientView,
  ConsentAnswerView,
  ContributionView,
  ConversationView,
  InstanceLimitsView,
  MemberView,
  OrganizationLimitsView,
  OrganizationView,
  SkillView,
  WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWicaClient } from './context.ts'

export type ResourceState<A> =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly value: A }
  | { readonly state: 'failed'; readonly failure: ClientFailure }

/** What a read answers, with the function that reads it again after a change. */
export type Resource<A> = ResourceState<A> & { readonly reload: () => Promise<void> }

/**
 * What `read` answers through the client, read when the component appears, again when the client
 * or `key` changes, such as the organization it reads, and on `reload`. A read that answers after
 * a newer one started is dropped.
 */
export function useResource<A>(
  read: (client: WicaClient) => ClientResult<A>,
  key?: string,
): Resource<A> {
  const client = useWicaClient()
  const [state, setState] = useState<ResourceState<A>>({ state: 'loading' })
  const latest = useRef(read)
  latest.current = read
  const generation = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++generation.current
    const result = await latest.current(client)
    if (mine !== generation.current) return
    setState(
      result.ok
        ? { state: 'ready', value: result.value }
        : { state: 'failed', failure: result.failure },
    )
    // `key` names what `read` reads: a new one reads again.
  }, [client, key])
  useEffect(() => {
    void reload()
    return () => {
      generation.current++
    }
  }, [reload])
  return { ...state, reload }
}

/** The person's account: their name, whether they administer the instance, and their roles. */
export const useAccount = (): Resource<AccountView> => useResource((client) => client.me())

/** The skills the person may use or manage. */
export const useSkills = (): Resource<{ skills: SkillView[] }> =>
  useResource((client) => client.skills())

/** The person's API keys, without their tokens. */
export const useApiKeys = (): Resource<{ keys: ApiKeyView[] }> =>
  useResource((client) => client.apiKeys())

/** The person's answers to the association's texts. */
export const useConsentAnswers = (): Resource<{ answers: ConsentAnswerView[] }> =>
  useResource((client) => client.consentAnswers())

/** The conversations the person gave to the commons. */
export const useContributions = (): Resource<{ contributions: ContributionView[] }> =>
  useResource((client) => client.contributions())

/** The person's trash, last deleted first; Wica erases each conversation 30 days after. */
export const useTrash = (): Resource<{ conversations: ConversationView[] }> =>
  useResource((client) => client.trashed())

/** The accounts of the instance, for its admins; `Forbidden` for anyone else. */
export const useAdminAccounts = (): Resource<{ accounts: AdminAccountView[] }> =>
  useResource((client) => client.accounts())

/** An organization with its members, their names and roles; `Forbidden` for someone outside it. */
export const useOrganization = (
  organizationId: string,
): Resource<OrganizationView & { members: MemberView[] }> =>
  useResource((client) => client.organization(organizationId), organizationId)

/** The accounts an organization's admins may add, by name. */
export const useOrganizationCandidates = (
  organizationId: string,
): Resource<{ candidates: CandidateView[] }> =>
  useResource((client) => client.organizationCandidates(organizationId), organizationId)

/** The usage limits of an organization and its members, and what they spent this month. */
export const useOrganizationLimits = (organizationId: string): Resource<OrganizationLimitsView> =>
  useResource((client) => client.organizationLimits(organizationId), organizationId)

/** The usage limits of this Wica and every account, for its admins. */
export const useInstanceLimits = (): Resource<InstanceLimitsView> =>
  useResource((client) => client.instanceLimits())

/** The services that need a registered client, and whether one was given, for the admins. */
export const useConnectorClients = (): Resource<{ clients: ConnectorClientView[] }> =>
  useResource((client) => client.connectorClients())
