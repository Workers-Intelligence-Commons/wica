// The skills in the public API (ADR 0008), mounted under `/api/skills`: a person lists the skills
// they may use, and creates, edits and removes theirs, their organization's or the instance's.
// Every route asks the authorization first (ADR 0020), and every skill holds the Agent Skills
// format.

import type {
  NewSkillBody,
  SkillPatchBody,
  SkillView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import {
  authenticated,
  type AuthorizedEnv,
  type Authorization,
  gate,
  type KindRights,
  ownerFromView,
  ownerResource,
  ownerView,
  readOwner,
  readVisibility,
  refuse,
} from '../authz/port.ts'
import { type OrgStore, ownVisibility, type Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import { type Skill, type SkillStore, type SkillStoreFailure, skillResource } from './port.ts'
import { skillProblem } from './skills.ts'

export type SkillRoutesOptions = {
  readonly authenticator: Authenticator
  readonly authorization: Authorization
  readonly store: SkillStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly now: () => Date
  readonly newId: () => string
}

type Env = AuthorizedEnv

/** The actions on skills, and how the API names one it does not find. */
const SKILLS: KindRights = { use: 'skill.use', manage: 'skill.manage', unknown: 'UnknownSkill' }

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const optionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'

function readNew(value: unknown): NewSkillBody | null {
  if (!isRecord(value)) return null
  const { name, description, body: instructions } = value
  if (typeof name !== 'string' || typeof description !== 'string') return null
  if (typeof instructions !== 'string') return null
  const owner = value.owner === undefined ? undefined : readOwner(value.owner)
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (owner === null || visibility === null) return null
  return {
    name,
    description,
    body: instructions,
    ...(owner ? { owner } : {}),
    ...(visibility ? { visibility } : {}),
  }
}

function readPatch(value: unknown): SkillPatchBody | null {
  if (!isRecord(value)) return null
  const { name, description, body: instructions } = value
  if (!optionalText(name) || !optionalText(description) || !optionalText(instructions)) return null
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (visibility === null) return null
  return {
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    ...(instructions === undefined ? {} : { body: instructions }),
    ...(visibility ? { visibility } : {}),
  }
}

export const skillView = (skill: Skill, manage: boolean): SkillView => ({
  id: skill.id,
  name: skill.name,
  description: skill.description,
  body: skill.body,
  owner: ownerView(skill.placement.owner),
  visibility: skill.placement.visibility,
  createdBy: skill.createdBy,
  manage,
  createdAt: skill.createdAt.toISOString(),
  updatedAt: skill.updatedAt.toISOString(),
})

const storeRefusal = (c: Context, failure: SkillStoreFailure) => {
  switch (failure._tag) {
    case 'NameTaken':
      return refuse(c, 'NameTaken', 'A skill of the same owner already has this name.')
    case 'UnknownSkill':
      return refuse(c, 'UnknownSkill')
    case 'StorageUnavailable':
      return refuse(c, 'StorageUnavailable')
  }
}

const answer = (c: Context, result: Result<Skill, SkillStoreFailure>, status = 200) =>
  result.ok
    ? c.json(skillView(result.value, true), status as 200 | 201)
    : storeRefusal(c, result.failure)

export function skillRoutes(options: SkillRoutesOptions): Hono<Env> {
  const { authenticator, authorization, store, orgs, now } = options
  const app = new Hono<Env>()

  app.use(authenticated(authenticator))
  const { deny, denyOwn, managed: managedBy, usable, placementRefusal } = gate(authorization, orgs)

  /**
   * The skill of the route's `:id` once the principal may manage it, or the refusal: one it may not
   * even use looks unknown.
   */
  const managed = (c: Context<Env>): Promise<Skill | Response> =>
    managedBy(c, SKILLS, () => store.get(c.req.param('id') ?? ''), skillResource)

  app.get('/', async (c) => {
    const refused = await denyOwn(c, 'skill.use')
    if (refused) return refused
    const viewer = await orgs.viewer(c.var.person)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const visible = await store.visibleTo({
      personId: c.var.person,
      organizationIds: [...viewer.value.organizations.keys()],
    })
    if (!visible.ok) return refuse(c, 'StorageUnavailable')
    const shown = await usable(c, SKILLS, visible.value, skillResource)
    if (shown instanceof Response) return shown
    return c.json({ skills: shown.map(({ item, manage }) => skillView(item, manage)) })
  })

  app.post('/', async (c) => {
    const refused = await denyOwn(c, 'skill.manage')
    if (refused) return refused
    const given = readNew(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    const owner = ownerFromView(given.owner ?? { kind: 'person', id: c.var.person })
    const creating = await deny(c, 'skill.manage', ownerResource(owner))
    if (creating) return creating
    const text = {
      name: given.name,
      description: given.description.trim(),
      body: given.body.trim(),
    }
    const problem = skillProblem(text)
    if (problem) return refuse(c, 'InvalidRequest', problem)
    const placement: Placement = { owner, visibility: given.visibility ?? ownVisibility(owner) }
    const id = options.newId()
    const placed = await placementRefusal(c, 'skill', id, placement)
    if (placed) return placed
    const at = now()
    return answer(
      c,
      await store.create({
        id,
        ...text,
        placement,
        createdBy: c.var.person,
        createdAt: at,
        updatedAt: at,
      }),
      201,
    )
  })

  app.patch('/:id', async (c) => {
    const skill = await managed(c)
    if (skill instanceof Response) return skill
    const patch = readPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    const text = {
      name: patch.name ?? skill.name,
      description: patch.description?.trim() ?? skill.description,
      body: patch.body?.trim() ?? skill.body,
    }
    const problem = skillProblem(text)
    if (problem) return refuse(c, 'InvalidRequest', problem)
    const placement =
      patch.visibility === undefined
        ? undefined
        : { owner: skill.placement.owner, visibility: patch.visibility }
    if (placement) {
      const placed = await placementRefusal(c, 'skill', skill.id, placement)
      if (placed) return placed
    }
    return answer(
      c,
      await store.update(skill.id, { ...text, ...(placement ? { placement } : {}) }, now()),
    )
  })

  app.delete('/:id', async (c) => {
    const skill = await managed(c)
    if (skill instanceof Response) return skill
    const removed = await store.remove(skill.id)
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  return app
}
