// What the skills module does with skills beside storing them: the checks of the Agent Skills
// format, and the skills of one conversation (the `load_skill` tool of the harness, reading Wica's
// storage).

import {
  parseSkill,
  SkillFormatInvalid,
  type SkillsKit,
  skillsKit,
} from '@workers-intelligence-commons/harness/skills'
import { ok, type Result } from '../result.ts'
import {
  type Skill,
  type SkillStore,
  type SkillText,
  type StorageUnavailable,
  writtenByAnother,
} from './port.ts'

export type { SkillText } from './port.ts'

/** The longest instructions a skill holds. */
export const SKILL_BODY_MAX = 100_000

/** The skill as its `SKILL.md`; a JSON string is a valid YAML scalar. */
export const skillMarkdown = (skill: SkillText): string =>
  `---\nname: ${JSON.stringify(skill.name)}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.body}\n`

/** The folder the harness reads a skill from; its last segment is the skill's name. */
const location = (skill: Pick<Skill, 'id' | 'name'>) => `skills/${skill.id}/${skill.name}`

/** The one of a skill that comes with Wica. */
const ownLocation = (s: SkillText) => location({ id: 'wica', name: s.name })

/** Why the skill breaks the Agent Skills format; `null` when it holds. */
export function skillProblem(skill: SkillText): string | null {
  if (!skill.body.trim()) return 'The instructions are empty.'
  if (skill.body.length > SKILL_BODY_MAX)
    return `The instructions are longer than ${SKILL_BODY_MAX} characters.`
  const parsed = parseSkill(skillMarkdown(skill), location({ id: 'new', name: skill.name }))
  return parsed instanceof SkillFormatInvalid ? parsed.message : null
}

/** Which of these skills of `store` another person than `personId` wrote (ADR 0082). */
export const ofOthers =
  (store: Pick<SkillStore, 'get'>) =>
  async (
    personId: string,
    skills: readonly string[],
  ): Promise<Result<readonly string[], StorageUnavailable>> => {
    const others: string[] = []
    for (const id of skills) {
      const skill = await store.get(id)
      if (!skill.ok) return skill
      if (skill.value !== null && writtenByAnother(skill.value, personId)) others.push(id)
    }
    return ok(others)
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
 * opened is what the model reads. `usable` is asked on the skill as stored at each load, so a
 * skill made private, or one of an organization the person left, no longer loads, and one someone
 * else wrote loads as the person accepted it; it answers `null` for one that is not used. `own` are the
 * skills that come with Wica, whose names no other skill takes.
 */
export function conversationSkills(
  skills: readonly Skill[],
  store: SkillStore,
  usable: (skill: Skill) => Promise<Skill | null>,
  own: readonly SkillText[] = [],
): SkillsKit {
  const ownNames = new Set(own.map((s) => s.name))
  const others = skills.filter((s) => !ownNames.has(s.name))
  const ownByPath = new Map(own.map((s) => [`${ownLocation(s)}/SKILL.md`, s]))
  const byPath = new Map(others.map((s) => [`${location(s)}/SKILL.md`, s.id]))
  return skillsKit(
    [
      ...own.map((s) => ({ name: s.name, description: s.description, location: ownLocation(s) })),
      ...others.map((s) => ({ name: s.name, description: s.description, location: location(s) })),
    ],
    async (path) => {
      const ofWica = ownByPath.get(path)
      if (ofWica !== undefined) return skillMarkdown(ofWica)
      const id = byPath.get(path)
      // A skill of Wica is its `SKILL.md` alone.
      if (id === undefined) throw new Error(`this skill has no file ${path}`)
      const found = await store.get(id)
      if (!found.ok) throw new Error("Wica's storage is unavailable")
      const read = found.value === null ? null : await usable(found.value)
      if (read === null) throw new Error('this skill was removed')
      return skillMarkdown(read)
    },
  )
}
