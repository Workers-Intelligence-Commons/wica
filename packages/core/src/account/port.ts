// The person's own account in the public API (ADR 0008): who they are and their roles, their
// answers to the association's texts and the conversations they gave (ADR 0015), and everything
// the account holds as one file. This file names what its services need from the rest of Wica,
// which the composition gives them.

import type { ButtonStore } from '../buttons/port.ts'
import type { Agents } from '../agents/port.ts'
import type { Erasure } from './erasure.ts'
export type { Erasure }
import type { ApiKeyStore, PeopleStore, SignIn } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { Usernames } from '../contacts/port.ts'
import type { BankStore } from '../banks/port.ts'
import type { ConnectorStore } from '../connectors/port.ts'
import type { Consents } from '../consent/port.ts'
import type { GiftStore } from '../gifts/port.ts'
import type { MachineStore } from '../machines/port.ts'
import type { ModelAccessStore } from '../models/port.ts'
import type { NoteStore } from '../notes/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Secrets } from '../secrets/port.ts'
import type { PermissionStore } from '../permissions/port.ts'
import type { SkillStore } from '../skills/port.ts'
import type { SyncLog } from '../sync/port.ts'
import type { Bytes, Files, StoredFile } from '../files/port.ts'
import type { Shelf } from '../shelf/port.ts'
import type { Result } from '../result.ts'

export type AccountOptions = {
  /** How people come in, which may ask something of them; `null` on a Wica of one person. */
  readonly signIn: Pick<SignIn, 'awaited' | 'turnedAway'> | null
  /** Decides every call before it acts. */
  readonly authorization: Authorization
  readonly people: Pick<PeopleStore, 'get' | 'endSetup' | 'show'>
  readonly orgs: Pick<OrgStore, 'viewer' | 'organization' | 'instanceAdmins'>
  readonly agents: Pick<Agents, 'everything' | 'notificationSettings' | 'timers' | 'checks'>
  /** The username each person is found by. */
  readonly names: Pick<Usernames, 'of'>
  /**
   * The streams' log as it leaves Wica, without the secrets of its calls (`shownLog`, ADR 0060),
   * from which the export reads each conversation.
   */
  readonly log: Pick<SyncLog, 'snapshot'>
  readonly buttons: Pick<ButtonStore, 'of'>
  /** The notes of the person and of each of their agents (ADR 0058). */
  readonly notes: Pick<NoteStore, 'list' | 'read'>
  /** The links by which the person gives a copy of a Wicamarade (ADR 0109). */
  readonly gifts: Pick<GiftStore, 'of'>
  readonly machines: Pick<MachineStore, 'machines' | 'endpoints'>
  readonly models: Pick<ModelAccessStore, 'servers' | 'defaultModel'>
  readonly banks: Pick<BankStore, 'of'>
  /** What the person lets go ahead without asking (ADR 0084). */
  readonly permissions: Pick<PermissionStore, 'ofPerson'>
  readonly skills: Pick<SkillStore, 'ownedBy'>
  readonly apiKeys: Pick<ApiKeyStore, 'list'>
  readonly connectors: Pick<ConnectorStore, 'visibleTo'>
  /** The files of the person's conversations, which the export holds (ADR 0072). */
  readonly files: Pick<Files, 'of' | 'open' | 'space'>
  /** What is on the shelves of the person's conversations, which the export holds (ADR 0073). */
  readonly shelf: Pick<Shelf, 'of' | 'thing' | 'versions' | 'version'>
  /**
   * How the person's files and texts leave Wica without the secrets it knows (ADR 0060): those of
   * the calls that returned a file, and those an agent wrote in a text. The failure when those
   * secrets could not be read.
   */
  readonly shown: (personId: string) => Promise<
    Result<
      {
        readonly file: (file: StoredFile, bytes: Bytes) => Bytes
        readonly text: (text: string) => string
      },
      { readonly _tag: string }
    >
  >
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
