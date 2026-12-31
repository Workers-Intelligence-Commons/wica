// What a screen reader says of the "Comment" buttons of a text (ADR 0073).

import { expect, test } from 'bun:test'
import { blocksOf } from '@workers-intelligence-commons/wica-client/merge'
import { commentNames } from '../src/shelf/comment-names.ts'

test('each "Comment" button of a text has a name of its own, of six words at most', () => {
  const text = [
    '# Fête',
    'Venez samedi avec une chaise.',
    'Venez samedi avec une table, et **bonne** humeur.',
    'Le voisin 8 apporte un plat.',
    '---',
    '- [ ] Réserver les tréteaux',
  ].join('\n\n')
  const nameOf = commentNames(text)
  const names = blocksOf(text).map(nameOf)
  expect(names).toEqual([
    'Comment on “Fête”',
    'Comment on 2, “Venez samedi avec…”',
    'Comment on 3, “Venez samedi avec…”',
    'Comment on “Le voisin 8 apporte…”',
    'Comment on paragraph 5',
    'Comment on “Réserver les tréteaux”',
  ])
  for (const name of names) expect(name.split(' ').length).toBeLessThanOrEqual(6)
})
