// The skills as services (ADR 0056): the person, and their agents within what they were given, list
// the skills they may use, and create, edit, share and remove theirs, their organization's or the
// instance's. Every skill holds the Agent Skills format.

import type {
  NewSkillBody,
  SkillPatchBody,
  SkillView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  type Authorization,
  type KindRights,
  ownerFromView,
  ownerResource,
  ownerView,
  readOwner,
  rightsOf,
} from '../authz/port.ts'
import { type OrgStore, ownVisibility, type Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import {
  chosenBy,
  inList,
  writtenBy,
  type Input,
  isRecord,
  object,
  givesOthers,
  OWNER_INPUT,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import type { GrantStore } from '../grants/port.ts'
import {
  readAsAccepted,
  type Skill,
  type SkillStore,
  type SkillStoreFailure,
  skillResource,
} from './port.ts'
import { skillProblem } from './skills.ts'

export type SkillServicesOptions = {
  readonly authorization: Authorization
  readonly store: SkillStore
  readonly grants: Pick<GrantStore, 'accepted'>
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly now: () => Date
  readonly newId: () => string
}

/** The actions on skills, and how the API names one it does not find. */
const SKILLS: KindRights = {
  see: 'skill.see',
  use: 'skill.use',
  manage: 'skill.manage',
  unknown: 'UnknownSkill',
}

const optionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

function readNew(value: unknown): NewSkillBody | null {
  if (!isRecord(value)) return null
  const { name, description, body: instructions } = value
  if (typeof name !== 'string' || typeof description !== 'string') return null
  if (typeof instructions !== 'string') return null
  const owner = value.owner === undefined ? undefined : readOwner(value.owner)
  if (owner === null) return null
  return {
    name,
    description,
    body: instructions,
    ...(owner ? { owner } : {}),
  }
}

function readPatch(value: unknown): SkillPatchBody | null {
  if (!isRecord(value)) return null
  const { name, description, body: instructions } = value
  if (!optionalText(name) || !optionalText(description) || !optionalText(instructions)) return null
  return {
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    ...(instructions === undefined ? {} : { body: instructions }),
  }
}

export const skillView = (skill: Skill, manage: boolean): SkillView => {
  const { owner } = skill.placement
  const view = chosenBy(
    {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      body: skill.body,
      owner: ownerView(owner),
      visibility: skill.placement.visibility,
      createdBy: skill.createdBy,
      manage,
      createdAt: skill.createdAt.toISOString(),
      updatedAt: skill.updatedAt.toISOString(),
    },
    {
      owner: owner.kind === 'person' ? owner.personId : null,
      things: [{ kind: 'skill', id: skill.id, level: 'manage' }],
    },
  )
  // Nothing keeps who changed it since: it is the words of whoever has it, and of nobody known where
  // an organization or this Wica does.
  return writtenBy(view, owner.kind === 'person' ? [owner.personId] : [], ['description', 'body'])
}

const storeRefusal = (failure: SkillStoreFailure): Refusal =>
  failure._tag === 'NameTaken'
    ? new Refusal('NameTaken', 'A skill of the same owner already has this name.')
    : new Refusal(failure._tag)

/** What an agent is told of a skill that has a new text: never what it says. */
const NEW_TEXT =
  'This skill has a new text, which you do not read before the person accepts it. Go on with this one. When the person wants the new one, propose give_to_agent with its version from list_what_to_give.'

/** Why an agent does not write over a text it has not read (ADR 0082). */
const UNREAD_TEXT =
  'This skill has a text you have not read, which your change would erase. Change nothing and tell the person. Either they accept that text first, which you propose with give_to_agent and its version from list_what_to_give, and you then read the skill again before you change it. Or they change the skill themselves in Settings, Skills.'

const SKILL_ID = text('The id of the skill, from list_skills.')
const TEXTS = {
  name: text('1 to 64 lowercase letters, digits and single hyphens.'),
  description: text('What the skill does and when to use it, up to 1024 characters.'),
  body: text('The instructions, in Markdown.'),
}

export function skillServices(options: SkillServicesOptions): readonly Service[] {
  const { store, orgs, now } = options
  const {
    deny,
    erasable,
    managed: managedBy,
    seen,
    placementRefusal,
  } = rightsOf(options.authorization, orgs)

  /** The skill as the caller reads it: an agent, never a text its person did not accept. */
  const readBy = async (
    { principal, person }: ServiceCall,
    skill: Skill,
    manage: boolean,
  ): Promise<SkillView | Refusal | null> => {
    if (principal.kind !== 'agent') return skillView(skill, manage)
    const accepted = await options.grants.accepted(principal.agentId)
    if (!accepted.ok) return new Refusal('StorageUnavailable')
    const read = readAsAccepted(skill, person, accepted.value)
    return (
      read && { ...skillView(read.skill, manage), ...(read.newer ? { newText: NEW_TEXT } : {}) }
    )
  }
  const answer = async (call: ServiceCall, result: Result<Skill, SkillStoreFailure>) =>
    result.ok ? readBy(call, result.value, true) : storeRefusal(result.failure)

  const managed = (
    { principal }: ServiceCall,
    input: Input,
    settled = managedBy,
  ): Promise<Skill | Refusal> =>
    settled(
      principal,
      SKILLS,
      () => store.get(typeof input.skill === 'string' ? input.skill : ''),
      skillResource,
    )

  return [
    {
      name: 'list_skills',
      kind: 'read',
      right: 'skill.use',
      description:
        'List the skills the person may use, with the instructions of each and who may use it. A skill someone else wrote is listed without its words: give `skill` to read that one whole.',
      input: object({ skill: text('The id of one skill, to read it alone and whole.') }),
      async run(call, input) {
        const { principal, person } = call
        const viewer = await orgs.viewer(person)
        if (!viewer.ok) return new Refusal('StorageUnavailable')
        const visible = await store.visibleTo({
          personId: person,
          organizationIds: [...viewer.value.organizations.keys()],
        })
        if (!visible.ok) return new Refusal('StorageUnavailable')
        const shown = await seen(principal, SKILLS, visible.value, skillResource)
        if (shown instanceof Refusal) return shown
        const skills = []
        for (const { item, manage, erase } of shown) {
          const read = await readBy(call, item, manage)
          if (read instanceof Refusal) return read
          if (read !== null) skills.push({ ...read, erase })
        }
        if (input.skill === undefined) return inList({ skills })
        const one = skills.filter(({ id }) => id === input.skill)
        return one.length === 0 ? new Refusal('UnknownSkill') : { skills: one }
      },
    },
    {
      name: 'create_skill',
      kind: 'change',
      gives: givesOthers,
      right: 'skill.manage',
      description:
        "Save a new skill, in the person's private skills unless told otherwise. A skill is a name, a description of when to use it, and instructions in Markdown; conversations that start after it is saved can load it.",
      input: object({ ...TEXTS, owner: OWNER_INPUT }, ['name', 'description', 'body']),
      async run(call, input) {
        const { principal, person } = call
        const given = readNew(input)
        if (given === null) return new Refusal('InvalidRequest')
        const owner = ownerFromView(given.owner ?? { kind: 'person', id: person })
        const creating = await deny(principal, 'skill.manage', ownerResource(owner))
        if (creating) return creating
        const skill = {
          name: given.name,
          description: given.description.trim(),
          body: given.body.trim(),
        }
        const problem = skillProblem(skill)
        if (problem) return new Refusal('InvalidRequest', problem)
        const placement: Placement = { owner, visibility: ownVisibility(owner) }
        const id = options.newId()
        const placed = await placementRefusal(principal, 'skill', id, placement)
        if (placed) return placed
        const at = now()
        return answer(
          call,
          await store.create({
            id,
            ...skill,
            placement,
            createdBy: person,
            createdAt: at,
            updatedAt: at,
          }),
        )
      },
    },
    {
      name: 'update_skill',
      kind: 'change',
      right: 'skill.manage',
      description: 'Change the name, the description or the instructions of a skill.',
      input: object({ skill: SKILL_ID, ...TEXTS }, ['skill']),
      async run(call, input) {
        const skill = await managed(call, input)
        if (skill instanceof Refusal) return skill
        const patch = readPatch(input)
        if (patch === null) return new Refusal('InvalidRequest')
        const { principal, person } = call
        const words = patch.description !== undefined || patch.body !== undefined
        if (principal.kind === 'agent' && words) {
          const accepted = await options.grants.accepted(principal.agentId)
          if (!accepted.ok) return new Refusal('StorageUnavailable')
          const read = readAsAccepted(skill, person, accepted.value)
          if (read === null || read.newer) return new Refusal('Changed', UNREAD_TEXT)
        }
        const next = {
          name: patch.name ?? skill.name,
          description: patch.description?.trim() ?? skill.description,
          body: patch.body?.trim() ?? skill.body,
        }
        const problem = skillProblem(next)
        if (problem) return new Refusal('InvalidRequest', problem)
        return answer(call, await store.update(skill.id, next, now()))
      },
    },
    {
      name: 'delete_skill',
      kind: 'erases',
      right: 'skill.manage',
      description: 'Delete a skill for good, which only its owner does.',
      input: object({ skill: SKILL_ID }, ['skill']),
      async run(call, input) {
        const skill = await managed(call, input, erasable)
        if (skill instanceof Refusal) return skill
        const removed = await store.remove(skill.id)
        return removed.ok ? null : new Refusal('StorageUnavailable')
      },
    },
  ]
}
