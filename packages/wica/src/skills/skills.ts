// What the skills module does with skills beside storing them: the checks of the Agent Skills
// format, the skills of one conversation (the `load_skill` tool of the harness, reading Wica's
// storage), and the `create_skill` tool, which saves a private skill once the person approved it.

import type { PromiseTools, ToolRun, ToolSpec } from '@workers-intelligence-commons/harness'
import {
  parseSkill,
  SkillFormatInvalid,
  type SkillsKit,
  skillsKit,
} from '@workers-intelligence-commons/harness/skills'
import type { Placement } from '../orgs/port.ts'
import type { Skill, SkillStore } from './port.ts'

export const CREATE_SKILL_TOOL = 'create_skill'
/** The longest instructions a skill holds. */
export const SKILL_BODY_MAX = 100_000

/** Set on the `create_skill` tool, so permission rules can tell it apart. */
export const SKILL_TOOL_META = { source: 'wica-skills' } as const

type SkillText = Pick<Skill, 'name' | 'description' | 'body'>

/** The skill as its `SKILL.md`; a JSON string is a valid YAML scalar. */
export const skillMarkdown = (skill: SkillText): string =>
  `---\nname: ${JSON.stringify(skill.name)}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.body}\n`

/** The folder the harness reads a skill from; its last segment is the skill's name. */
const location = (skill: Pick<Skill, 'id' | 'name'>) => `skills/${skill.id}/${skill.name}`

/** Why the skill breaks the Agent Skills format; `null` when it holds. */
export function skillProblem(skill: SkillText): string | null {
  if (!skill.body.trim()) return 'The instructions are empty.'
  if (skill.body.length > SKILL_BODY_MAX)
    return `The instructions are longer than ${SKILL_BODY_MAX} characters.`
  const parsed = parseSkill(skillMarkdown(skill), location({ id: 'new', name: skill.name }))
  return parsed instanceof SkillFormatInvalid ? parsed.message : null
}

/** How close a skill is to the person: their own first, then their organizations', then all. */
function rank(skill: Skill, personId: string): number {
  const { owner, visibility } = skill.placement
  if (owner.kind === 'person' && owner.personId === personId) return 0
  if (owner.kind === 'organization' || visibility.level === 'organization') return 1
  return 2
}

/**
 * For each name, the skill closest to the person, the oldest among equals, so each name the model
 * sees is one skill.
 */
export function closestSkills(skills: readonly Skill[], personId: string): Skill[] {
  const chosen = new Map<string, Skill>()
  const ordered = skills.toSorted(
    (a, b) =>
      rank(a, personId) - rank(b, personId) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )
  for (const skill of ordered) if (!chosen.has(skill.name)) chosen.set(skill.name, skill)
  return [...chosen.values()].toSorted((a, b) => a.name.localeCompare(b.name))
}

/**
 * The skills of a conversation: their list for the instructions, and the `load_skill` tool, which
 * reads each skill from the storage when the model loads it, so an edit since the conversation
 * opened is what the model reads. `mayUse` is asked on the skill as stored at each load, so a
 * skill made private, or one of an organization the person left, no longer loads.
 */
export function conversationSkills(
  skills: readonly Skill[],
  store: SkillStore,
  mayUse: (skill: Skill) => Promise<boolean>,
): SkillsKit {
  const byPath = new Map(skills.map((s) => [`${location(s)}/SKILL.md`, s.id]))
  return skillsKit(
    skills.map((s) => ({ name: s.name, description: s.description, location: location(s) })),
    async (path) => {
      const id = byPath.get(path)
      // A skill of Wica is its `SKILL.md` alone.
      if (id === undefined) throw new Error(`this skill has no file ${path}`)
      const found = await store.get(id)
      if (!found.ok) throw new Error("Wica's storage is unavailable")
      if (found.value === null || !(await mayUse(found.value)))
        throw new Error('this skill was removed')
      return skillMarkdown(found.value)
    },
  )
}

const CREATE_SPEC: ToolSpec = {
  name: CREATE_SKILL_TOOL,
  description:
    "Saves a new skill in the person's private skills, once they approve it. A skill is a name, " +
    'a description of when to use it, and instructions in Markdown; conversations that start ' +
    'after it is saved can load it.',
  inputSchema: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: '1 to 64 lowercase letters, digits and single hyphens.',
      },
      description: {
        type: 'string',
        description: 'What the skill does and when to use it, up to 1024 characters.',
      },
      instructions: { type: 'string', description: 'The instructions, in Markdown.' },
    },
    required: ['name', 'description', 'instructions'],
    additionalProperties: false,
  },
  modes: ['awaited'],
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  meta: SKILL_TOOL_META,
}

const said = (text: string, isError = false): ToolRun => ({
  type: 'done',
  output: [{ type: 'text', text }],
  ...(isError ? { isError: true } : {}),
})

/**
 * The `create_skill` tool, which saves a private skill of `personId`. No rule of Wica allows it,
 * so each call waits for the person's approval, which shows them the whole skill first.
 */
export function createSkillTool(deps: {
  readonly store: SkillStore
  readonly personId: string
  readonly now: () => Date
  readonly newId: () => string
}): PromiseTools {
  return {
    list: () => [CREATE_SPEC],
    async run(request) {
      if (request.tool !== CREATE_SKILL_TOOL) return said(`There is no tool ${request.tool}.`, true)
      const { name, description, instructions } = (request.input ?? {}) as Record<string, unknown>
      if (
        typeof name !== 'string' ||
        typeof description !== 'string' ||
        typeof instructions !== 'string'
      )
        return said('name, description and instructions must be texts.', true)
      const text = { name, description: description.trim(), body: instructions.trim() }
      const problem = skillProblem(text)
      if (problem) return said(`The skill was not saved: ${problem}`, true)
      const at = deps.now()
      const placement: Placement = {
        owner: { kind: 'person', personId: deps.personId },
        visibility: { level: 'private' },
      }
      const saved = await deps.store.create({
        id: deps.newId(),
        ...text,
        placement,
        createdBy: deps.personId,
        createdAt: at,
        updatedAt: at,
      })
      if (saved.ok) return said(`The skill ${name} is saved in the private skills.`)
      return saved.failure._tag === 'NameTaken'
        ? said(`A private skill named ${name} already exists.`, true)
        : said("The skill was not saved: Wica's storage is unavailable.", true)
    },
  }
}
