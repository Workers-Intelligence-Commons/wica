// The person's own account in the public API (ADR 0008): who they are and their roles, their
// answers to the association's texts and the conversations they gave (ADR 0015), and everything
// the account holds as one file. This file names what its services need from the rest of Wica,
// which the composition gives them.

import type { AgentFailure, Agents } from '../agents/port.ts'
import type { Erasure } from './erasure.ts'
export type { Erasure }
import type { ApiKeyStore, Authenticator, GuestStore, PeopleStore, SignIn } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { ConnectorStore } from '../connectors/port.ts'
import type { Consents } from '../consent/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Secrets } from '../secrets/port.ts'
import type { PermissionStore } from '../permissions/port.ts'
import type { SkillStore } from '../skills/port.ts'
import type { SyncLog } from '../sync/port.ts'
import type { Bytes, Files, StoredFile } from '../files/port.ts'
import type { Shelf } from '../shelf/port.ts'
import type { Result } from '../result.ts'

/** Where each guest's conversations live when they live apart from the people's. */
export type GuestsApart = {
  /** Moves the conversations of `guestOwner` to the person; returns how many moved. */
  readonly take: (personId: string, guestOwner: string) => Promise<Result<number, AgentFailure>>
}

export type AccountOptions = {
  readonly authenticator: Authenticator
  /** How people come in, which may ask something of them; `null` on a Wica of one person. */
  readonly signIn: Pick<SignIn, 'awaited' | 'turnedAway'> | null
  /** Decides every call before it acts. */
  readonly authorization: Authorization
  readonly people: Pick<PeopleStore, 'get' | 'endSetup' | 'setTheme' | 'erase'>
  readonly orgs: Pick<OrgStore, 'viewer' | 'organization' | 'instanceAdmins'>
  readonly agents: Pick<Agents, 'everything' | 'notificationSettings' | 'takeGuestConversations'>
  /** The guest keys, whose conversations a person takes over once signed in. */
  readonly guests: Pick<GuestStore, 'delete'>
  /**
   * Moves a guest's conversations to the person when they live apart from the person's, as in the
   * guest's own Durable Object on Cloudflare; absent, they live together and
   * `agents.takeGuestConversations` moves them.
   */
  readonly guestsApart?: GuestsApart
  /**
   * The streams' log as it leaves Wica, without the secrets of its calls (`shownLog`, ADR 0060),
   * from which the export reads each conversation.
   */
  readonly log: Pick<SyncLog, 'snapshot'>
  /** What the person lets go ahead without asking (ADR 0084). */
  readonly permissions: Pick<PermissionStore, 'ofPerson'>
  readonly skills: Pick<SkillStore, 'ownedBy'>
  readonly apiKeys: Pick<ApiKeyStore, 'list'>
  readonly connectors: Pick<ConnectorStore, 'visibleTo'>
  /** The files of the person's conversations, which the export holds (ADR 0072). */
  readonly files: Pick<Files, 'of' | 'open'>
  /** What is on the shelves of the person's conversations, which the export holds (ADR 0073). */
  readonly shelf: Pick<Shelf, 'of' | 'thing' | 'versions' | 'version'>
  /**
   * How the bytes of the person's files leave Wica, without the secrets of the calls that returned
   * them (ADR 0060); the failure when those secrets could not be read.
   */
  readonly shownFiles: (
    personId: string,
  ) => Promise<Result<(file: StoredFile, bytes: Bytes) => Bytes, { readonly _tag: string }>>
  /** Absent, the export names no secret. */
  readonly secrets?: Pick<Secrets, 'list'>
  /** Absent, the instance is self-hosted: no answers. */
  readonly consents?: Pick<Consents, 'answers'>
  /** Erases the person's account; absent, the API offers no deletion of the account. */
  readonly erasure?: Erasure
  /** The stream of a conversation. */
  readonly conversationStream: (conversationId: string) => string
  readonly now: () => Date
}
