// The question the authorization module answers (ADR 0020, 0040): the actions, the resources they
// act on, and the port that decides. The module's port re-exports it; the route helpers build on it.

import type { Principal } from '../auth/port.ts'
import type { SharedKind } from '../access-rows.ts'
import type { Owner, Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'

/**
 * Every action Wica decides on, a closed list. A role, a credential's rights and an agent's
 * rights are sets of these.
 */
export const ACTIONS = [
  // Conversations, with an agent or none (ADR 0023), and agents.
  /**
   * See a conversation and its agent; on a person, list their agents, channels and conversations
   * and search them.
   */
  'conversation.see',
  /**
   * Send to a conversation, answer its questions, stop its work and resume it, and edit an earlier
   * message.
   */
  'conversation.talk',
  /** Erase it for good, which only its owner does. */
  'conversation.erase',
  /** Agree to what its agent asks permission for, or refuse it. */
  'conversation.approve',
  /** On a person, start one of their conversations without agent. */
  'conversation.start',
  /** Rename and stop a conversation, and give it an agent. */
  'conversation.manage',
  /**
   * Time and budget an agent, give it a webhook, choose what it uses and
   * the rules of its tool calls.
   */
  'agent.manage',
  /** Give an agent its own tools: its history, its notes, its notifications and its questions. */
  'agent.tools',
  /** Read the notes kept for a person, an organization or the instance (ADR 0058). */
  'note.read',
  /** Write, edit and move those notes. */
  'note.write',
  /** Create an agent: on a person, one of theirs; on an organization, one that spends for it. */
  'agent.create',
  // What agents use. To see a thing is to find it in a list, with its name and what it is.
  'machine.see',
  'machine.use',
  /** Pair a machine, remove it and choose its Local servers. */
  'machine.manage',
  'connector.see',
  'connector.use',
  'connector.manage',
  'skill.see',
  /** Have a skill loaded in a conversation. */
  'skill.use',
  /** Create, edit and remove skills. */
  'skill.manage',
  /** Have Wica use a secret for a call. */
  'secret.use',
  /** Write, list and remove secrets. */
  'secret.manage',
  'model.see',
  'model.use',
  'model.manage',
  /**
   * Give a resource its owner and its visibility: create it there, or share it wider or narrower
   * (ADR 0040). Asked on the resource as it would be placed.
   */
  'resource.place',
  /** Remove a thing for good, which stays with its owner whoever manages it (ADR 0082). */
  'resource.erase',
  // A bank: what others may spend through a key of a person (ADR 0089).
  'bank.see',
  /** Have it pay for the work of one's own agents. */
  'bank.use',
  /** Make it, put credit in it, see who spent what, and remove it. */
  'bank.manage',
  // The things in a folder of a shelf, for those the folder alone is shared with (ADR 0082).
  'folder.see',
  'folder.write',
  /** Say who a thing is shared with, and how far (ADR 0082). */
  'access.manage',
  // A person's own settings.
  /** Read and change one's notification, permission and consent settings. */
  'settings.manage',
  // Administration.
  /** See an organization and its members. */
  'organization.see',
  /** Add, remove and change members below owner, and set the organization's rules. */
  'organization.administer',
  /** Make or remove owners. */
  'organization.own',
  /** Set the caps of the levels above agents. */
  'quota.set',
  /**
   * Create organizations, name the instance's admins, set the instance's rules, and administer
   * every organization.
   */
  'instance.administer',
] as const

export type Action = (typeof ACTIONS)[number]

/** The kinds of resource that have an owner and a visibility (ADR 0004). */
export type PlacedKind =
  | 'conversation'
  | 'machine'
  | 'model'
  | 'secret'
  | 'connector'
  | 'skill'
  | 'folder'
  | 'bank'

/**
 * What an action is done on. A person stands for what is theirs before it exists or as a whole:
 * their settings, the list of their agents, a new agent or conversation.
 */
export type Resource =
  | { readonly kind: 'instance' }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'person'; readonly id: string }
  | {
      readonly kind: PlacedKind
      readonly id: string
      readonly placement: Placement
      /**
       * The organization the resource is made for, when it is, though it belongs to a person
       * (ADR 0040): a conversation that spends for it.
       */
      readonly madeFor?: string
      /**
       * What it is shared through, when not by itself: a conversation is shared as a Wicamarade or
       * a channel, and the key of an access to models with that access. `null` shares it with nobody.
       */
      readonly sharedAs?: { readonly kind: SharedKind; readonly id: string } | null
    }

/**
 * The one builder of a placed resource: a resource of `kind` and `id` at `placement`, made for
 * the organization `madeFor` when it is.
 */
export const placed = (
  kind: PlacedKind,
  id: string,
  placement: Placement,
  madeFor?: string | null,
): Extract<Resource, { readonly placement: Placement }> => ({
  kind,
  id,
  placement,
  ...(madeFor ? { madeFor } : {}),
})

/** The level an owner stands for, on which creating and administering what it owns is asked. */
export const ownerResource = (owner: Owner): Resource =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

export type AuthorizationFailure = { readonly _tag: 'RightsUnavailable'; readonly cause: unknown }

/** The limits the rules put on what a principal does, which the module that counts it applies. */
export type Limits = {
  /** Messages the principal may send a day, counted in UTC days; `null` for no limit. */
  readonly dailyMessages: number | null
}

/** Decides every action of Wica. */
export interface Authorization {
  /**
   * Whether `principal` may do `action` on `resource`. An agent may do what its person
   * may, and only with the resources its person gave it (ADR 0056); given no machine, it may do
   * nothing on machines, such as pairing one for its person. A deactivated
   * person may do nothing, nor may their agents.
   */
  may(
    principal: Principal,
    action: Action,
    resource: Resource,
  ): Promise<Result<boolean, AuthorizationFailure>>
  /** The limits of `principal`, such as a guest's daily count of messages. */
  limits(principal: Principal): Promise<Result<Limits, AuthorizationFailure>>
  /** Whether the person is a guest, who has no account yet and what a guest has alone (ADR 0040). */
  isGuest(personId: string): Promise<Result<boolean, AuthorizationFailure>>
}
