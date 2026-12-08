// The skills in the public API (ADR 0008), mounted under `/api/skills`: a person lists the skills
// they may use, and creates, edits and removes theirs, their organization's or the instance's.
// Every route asks the authorization first (ADR 0020), and every skill holds the Agent Skills
// format.

import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type NewSkillBody,
  type OwnerView,
  type SkillPatchBody,
  type SkillView,
  type VisibilityView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Authenticator, Principal } from '../auth/port.ts'
import { type Action, type Authorization, ownerIdOf, type Resource } from '../authz/port.ts'
import { checkPlacement, type OrgStore, type Owner, type Placement } from '../orgs/port.ts'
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

type Env = { Variables: { principal: Principal; person: string } }

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readOwner(value: unknown): OwnerView | null {
  if (!isRecord(value)) return null
  if (value.kind === 'instance') return { kind: 'instance' }
  if ((value.kind === 'person' || value.kind === 'organization') && typeof value.id === 'string')
    return { kind: value.kind, id: value.id }
  return null
}

function readVisibility(value: unknown): VisibilityView | null {
  if (!isRecord(value)) return null
  if (value.level === 'private' || value.level === 'instance') return { level: value.level }
  if (value.level === 'organization' && typeof value.organizationId === 'string')
    return { level: 'organization', organizationId: value.organizationId }
  return null
}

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

const ownerOf = (owner: OwnerView): Owner =>
  owner.kind === 'person'
    ? { kind: 'person', personId: owner.id }
    : owner.kind === 'organization'
      ? { kind: 'organization', organizationId: owner.id }
      : { kind: 'instance' }

const ownerView = (owner: Owner): OwnerView =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

/** The resource whose right creates a skill for `owner`. */
const ownerResource = (owner: Owner): Resource =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

/** Adding a skill for the instance is administering it; for anyone else, managing theirs. */
const creating = (owner: Owner): Action =>
  owner.kind === 'instance' ? 'instance.administer' : 'skill.manage'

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

  app.use(async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'Unauthenticated')
    c.set('principal', found.value)
    c.set('person', ownerIdOf(found.value))
    await next()
  })

  const may = async (c: Context<Env>, action: Action, resource: Resource) => {
    const decided = await authorization.may(c.var.principal, action, resource)
    return decided.ok ? decided.value : null
  }
  /**
   * `null` when the principal may do `action` on skills of its person at all, or the refusal: a
   * credential without the right goes no further, whatever skill it names.
   */
  const denyOwn = async (c: Context<Env>, action: Action) => {
    const allowed = await may(c, action, { kind: 'person', id: c.var.person })
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    return allowed ? null : refuse(c, 'Forbidden')
  }

  /** The refusal of a placement that does not hold together for the request's person. */
  const placementRefusal = async (c: Context<Env>, placement: Placement) => {
    const viewer = await orgs.viewer(c.var.person)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const checked = checkPlacement(viewer.value, placement)
    if (checked.ok) return null
    return checked.failure._tag === 'NotAMember'
      ? refuse(c, 'NotAMember')
      : refuse(c, 'InvalidRequest', checked.failure._tag)
  }

  /**
   * The skill of the route's `:id` once the principal may manage it, or the refusal: one it may not
   * even use looks unknown.
   */
  const managed = async (c: Context<Env>): Promise<Skill | Response> => {
    const refused = await denyOwn(c, 'skill.manage')
    if (refused) return refused
    const found = await store.get(c.req.param('id') ?? '')
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const skill = found.value
    if (skill === null) return refuse(c, 'UnknownSkill')
    const resource = skillResource(skill)
    const [use, manage] = await Promise.all([
      may(c, 'skill.use', resource),
      may(c, 'skill.manage', resource),
    ])
    if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
    if (!use && !manage) return refuse(c, 'UnknownSkill')
    return manage ? skill : refuse(c, 'Forbidden')
  }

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
    const views: SkillView[] = []
    for (const skill of visible.value) {
      const resource = skillResource(skill)
      const [use, manage] = await Promise.all([
        may(c, 'skill.use', resource),
        may(c, 'skill.manage', resource),
      ])
      if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
      if (use || manage) views.push(skillView(skill, manage))
    }
    return c.json({ skills: views })
  })

  app.post('/', async (c) => {
    const refused = await denyOwn(c, 'skill.manage')
    if (refused) return refused
    const given = readNew(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    const owner = ownerOf(given.owner ?? { kind: 'person', id: c.var.person })
    const allowed = await may(c, creating(owner), ownerResource(owner))
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    if (!allowed) return refuse(c, 'Forbidden')
    const text = {
      name: given.name,
      description: given.description.trim(),
      body: given.body.trim(),
    }
    const problem = skillProblem(text)
    if (problem) return refuse(c, 'InvalidRequest', problem)
    const placement: Placement = {
      owner,
      visibility:
        given.visibility ??
        (owner.kind === 'organization'
          ? { level: 'organization', organizationId: owner.organizationId }
          : owner.kind === 'instance'
            ? { level: 'instance' }
            : { level: 'private' }),
    }
    const placed = await placementRefusal(c, placement)
    if (placed) return placed
    const at = now()
    return answer(
      c,
      await store.create({
        id: options.newId(),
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
      const placed = await placementRefusal(c, placement)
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
