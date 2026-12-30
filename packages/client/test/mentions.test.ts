import { describe, expect, test } from 'bun:test'
import { answerTo, type Mentionable, mentionedIn, mentionOf } from '../src/api/mentions.ts'

const of = (id: string, name: string, owner = 'ada', ownerName = owner): Mentionable => ({
  id,
  name,
  owner,
  ownerName,
})
const lou = of('lou', 'Lou')
const life = of('life', 'Vie perso')
const vie = of('vie', 'Vie')
const garden = of('garden', 'Jardin', 'sam')
const all = [lou, life, vie, garden]

describe('whom a message calls', () => {
  test('nobody without an @, however it names them', () => {
    expect(mentionedIn('Lou and Jardin, are you there?', all)).toEqual([])
    expect(mentionedIn('write to ada@lou or to me@jardin.example', all)).toEqual([])
  })

  test('each one an @ names, whatever the case, and with spaces or hyphens', () => {
    expect(mentionedIn('@jardin, then @LOU.', all)).toEqual(['lou', 'garden'])
    expect(mentionedIn('@Vie perso look', all)).toEqual(['life'])
    expect(mentionedIn('(@vie-perso)', all)).toEqual(['life'])
  })

  test('the longest name that is there, and only a whole one', () => {
    expect(mentionedIn('@vie look', all)).toEqual(['vie'])
    expect(mentionedIn('@louise @vie-courte @lou2', all)).toEqual([])
  })

  test('nobody that only a quote names', () => {
    expect(mentionedIn('> @Lou said so\n\nI agree', all)).toEqual([])
    expect(mentionedIn('> @Lou said so\n\n@Jardin what do you think?', all)).toEqual(['garden'])
  })

  test('of two with one name, the one of whoever writes, or the one the owner names', () => {
    const his = of('his', 'Lou', 'sam')
    const two = [lou, his]
    expect(mentionedIn('@Lou', two, 'sam')).toEqual(['his'])
    expect(mentionedIn('@Lou', two, 'dora')).toEqual(['lou'])
    expect(mentionedIn('@sam/lou', two, 'ada')).toEqual(['his'])
  })

  test('whoever the interface names, whatever their name', () => {
    const members = [...all, of('his', 'Lou', 'sam'), of('odd', 'C++ (v2)'), of('é', 'Élodie B.')]
    for (const member of members)
      expect(mentionedIn(`${mentionOf(member, members)} hello`, members)).toEqual([member.id])
  })
})

test('a reply quotes how the message began, without what it quoted, and wakes only its author', () => {
  const said = '> @Jardin earlier\n\nThe **train** is\nat 8.\n\nAnd the rest.'
  expect(answerTo(said, '@Lou')).toBe('> The train is at 8.\n\n@Lou ')
  expect(answerTo('@Jardin come')).toBe('> @Jardin come\n\n')
  expect(mentionedIn(`${answerTo('@Jardin come', '@Lou')}yes`, all)).toEqual(['lou'])
})

test('the longest name calls, whole or cut, and the whole one where both are as long', () => {
  const marie = { id: 'marie', name: 'Marie', owner: 'ada', alias: 'Marie' }
  const curie = {
    id: 'curie',
    name: 'Marie Curie de la recherche',
    owner: 'bob',
    alias: 'Marie Curie',
  }
  const analyst = { id: 'analyst', name: 'Data Analyst', owner: 'bob', alias: 'Data Analyst' }
  const second = { id: 'second', name: 'Data Analyst Pro', owner: 'ada', alias: 'Data Analyst 415' }
  const there = [second, marie, curie, analyst]
  expect(mentionedIn('@Marie Curie, what is left?', there)).toEqual(['curie'])
  expect(mentionedIn('@Marie, what is left?', there)).toEqual(['marie'])
  expect(mentionedIn('@Data Analyst 415', there)).toEqual(['second'])
  expect(mentionedIn('@Data-Analyst', [{ ...second, alias: 'Data Analyst' }, analyst])).toEqual([
    'analyst',
  ])
})
