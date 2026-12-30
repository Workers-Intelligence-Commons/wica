// What the agents of a Wiconseil read (ADR 0107): where they are as it opens, and what the one that
// writes the card is asked. Pure.

/** The first words an agent of a Wiconseil reads there. `whose`: whom the Wiconseil is for. */
export const wiconseilWelcome = (whose: string): string =>
  [
    `You are in a Wiconseil of ${whose}: several agents are asked the same question, each answers alone, and a card then says where they agree and where they disagree.`,
    'When the question comes, look first in your notes and what you can read for what you know about it, then answer with your own opinion: in the first sentence what you think or would do, then your reasons, then what would make you change your mind. Before you send it, read your first sentence alone: if it does not say which side you take, rewrite it.',
    'Do not write to another agent about the question, and do not ask what the others think: the card is of use only when each one thought alone.',
    'Your answer is the end of your part, and nobody writes back to you about it. When you lack something, say what you assumed and answer all the same.',
  ].join('\n\n')

/** What the agent that writes the card is asked. `missing`: the names of those who did not answer. */
export const cardRequest = (missing: readonly string[]): string =>
  [
    'Write the card of this Wiconseil. You have just been given what each agent answered, yours among them; your own answer counts as one, no more than the others.',
    'Write it in the language of the question, in Markdown, with two headings and nothing before, between or after them: the first for where they agree, the second for where they disagree. Under each, one short line for each point. Where they disagree, each line says who thinks what, by name, and why in a few words. When there is nothing to put under a heading, say so in one sentence there.',
    'Check each line before you send the card: find the answer it comes from. If you find none, remove the line. If one of those you put together under "agree" says otherwise, move it under "disagree".',
    'Do not say which one is right, and use no tool.',
    ...(missing.length === 0
      ? []
      : [
          `These did not answer, and the page already says so: ${missing.join(', ')}. Do not guess what they think.`,
        ]),
  ].join('\n\n')
