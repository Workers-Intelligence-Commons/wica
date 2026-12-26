// What a person's acceptance says of a proposed Wicamarade (ADR 0074): only what they changed, so
// that what they left alone stays what the crab wrote.

import { expect, test } from 'bun:test'
import { changesOf, placeWords, proposalOf } from '../src/newcomer/proposal.ts'

const proposed = proposalOf({
  name: 'Paperasse',
  context: 'Tu suis le courrier.',
  connectors: ['mail', 'calendar'],
  folder: 'Maison',
})

test('an acceptance says only what the person changed', () => {
  expect(changesOf(proposed, proposed)).toBeNull()
  // Neither a space around the name nor another order of the tools is a change.
  expect(
    changesOf(proposed, {
      ...proposed,
      name: ' Paperasse ',
      connectors: ['calendar', 'mail'],
    }),
  ).toBeNull()
  expect(changesOf(proposed, { ...proposed, name: 'Miche' })).toEqual({ name: 'Miche' })
  expect(changesOf(proposed, { ...proposed, connectors: ['mail'] })).toEqual({
    connectors: ['mail'],
  })
  // One tool in place of another keeps their number.
  expect(changesOf(proposed, { ...proposed, connectors: ['mail', 'notes'] })).toEqual({
    connectors: ['mail', 'notes'],
  })
  // Taken out of its folder.
  expect(changesOf(proposed, { ...proposed, folder: '' })).toEqual({ folder: '' })
})

test('a call a model wrote badly still shows as a proposal', () => {
  for (const input of [null, undefined, 'x', {}, { name: 3, connectors: 'mail', folder: null }])
    expect(proposalOf(input)).toEqual({ name: '', context: '', connectors: [], folder: '' })
})

test('the sheet says whom it works for, what it uses and where it goes', () => {
  expect(placeWords('Coop', ['Mail', 'Calendar', 'Notes'], 'Maison')).toBe(
    'It works for Coop, and uses Mail, Calendar and Notes. It goes in the folder Maison.',
  )
  expect(placeWords(null, [], '')).toBe('It uses none of your tools yet.')
})
