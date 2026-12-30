// What a person may give their agents of each kind (ADR 0040): the Connectors, the machines, the
// skills and the accesses to models the authorization lets the person use. The person chooses from
// these for each agent, and an agent never gets more.

import type {
  AgentResourcesView,
  GrantableSkillView,
  GrantableView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  type Action,
  asPerson,
  type Authorization,
  modelAccessId,
  type Resource,
} from '../authz/port.ts'
import { connectorResource, type ConnectorStore } from '../connectors/port.ts'
import { type MachineStore, machineResource } from '../machines/port.ts'
import type { ModelAccess } from '../models/port.ts'
import type { OrgStore, Owner } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type Skill, type SkillStore, skillResource, writtenByAnother } from '../skills/port.ts'

/** The resources as the person chooses among them, by name. */
const named = (items: readonly { id: string; name: string }[]): GrantableView[] =>
  items.map(({ id, name }) => ({ id, name })).toSorted((a, b) => a.name.localeCompare(b.name))

export type GrantableDeps = {
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly machines: Pick<MachineStore, 'machinesFor'>
  readonly skills: Pick<SkillStore, 'visibleTo'>
  readonly connectors: Pick<ConnectorStore, 'visibleTo'>
  readonly models: Pick<ModelAccess, 'reached'>
  /** How a person is called; `null` when that cannot be read. */
  readonly whoIs: (personId: string) => Promise<Writer | null>
}

type Writer = NonNullable<GrantableSkillView['shared']>['by']

type Failed = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Whose access it is, as the person reads it. */
function whose(owner: Owner, personId: string): string {
  switch (owner.kind) {
    case 'person':
      return owner.personId === personId ? 'yours' : 'shared with you'
    case 'organization':
      return `of ${owner.organizationId}`
    case 'instance':
      return 'of this Wica'
  }
}

export function grantable(
  deps: GrantableDeps,
): (personId: string) => Promise<Result<AgentResourcesView, Failed>> {
  return async (personId) => {
    const principal = asPerson(personId)
    const viewer = await deps.orgs.viewer(personId)
    if (!viewer.ok) return fail({ _tag: 'StorageUnavailable', cause: viewer.failure })
    const organizationIds = [...viewer.value.organizations.keys()]
    /** The items the person may do `action` on, by their resource. */
    const usable = async <T>(
      items: readonly T[],
      action: Action,
      resource: (item: T) => Resource,
    ): Promise<T[] | null> => {
      const kept: T[] = []
      for (const item of items) {
        const decided = await deps.authorization.may(principal, action, resource(item))
        if (!decided.ok) return null
        if (decided.value) kept.push(item)
      }
      return kept
    }

    const [machines, skills, connectors] = await Promise.all([
      deps.machines.machinesFor(personId, organizationIds),
      deps.skills.visibleTo({ personId, organizationIds }),
      deps.connectors.visibleTo({ personId, organizationIds }),
    ])
    if (!machines.ok) return fail({ _tag: 'StorageUnavailable', cause: machines.failure })
    if (!skills.ok) return fail({ _tag: 'StorageUnavailable', cause: skills.failure })
    if (!connectors.ok) return fail({ _tag: 'StorageUnavailable', cause: connectors.failure })
    const [usableMachines, usableSkills, usableConnectors] = await Promise.all([
      usable(machines.value, 'machine.use', machineResource),
      usable(skills.value, 'skill.use', skillResource),
      usable(connectors.value, 'connector.use', connectorResource),
    ])
    if (usableMachines === null || usableSkills === null || usableConnectors === null)
      return fail({ _tag: 'StorageUnavailable', cause: 'rights' })

    // The accesses to models: the person's own, each of their organizations', those shared with
    // them, and the instance's.
    const accesses = new Map<string, GrantableView>()
    for (const organizationId of [undefined, ...organizationIds]) {
      const reached = await deps.models.reached({
        principal,
        ...(organizationId === undefined ? {} : { organizationId }),
      })
      if (!reached.ok) return fail({ _tag: 'StorageUnavailable', cause: reached.failure })
      for (const { owner, provider } of reached.value) {
        const id = modelAccessId(owner, provider.id)
        accesses.set(id, { id, name: `${provider.name}, ${whose(owner, personId)}` })
      }
    }

    const read = (skill: Skill, by: Writer | null): GrantableSkillView | null => {
      const { id, name, description, body } = skill
      if (!writtenByAnother(skill, personId)) return { id, name }
      return by && { id, name, shared: { by, description, body } }
    }
    const readable = await Promise.all(
      usableSkills.map(async (skill) => {
        const { owner } = skill.placement
        return read(skill, owner.kind === 'person' ? await deps.whoIs(owner.personId) : null)
      }),
    )
    const views = readable.filter((it) => it !== null)
    if (views.length < readable.length)
      return fail({ _tag: 'StorageUnavailable', cause: 'who wrote a skill' })

    return ok({
      connectors: named(usableConnectors),
      machines: named(usableMachines),
      skills: views.toSorted((a, b) => a.name.localeCompare(b.name)),
      models: [...accesses.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
    })
  }
}
