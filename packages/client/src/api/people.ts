// People as each other sees them (ADR 0085): their usernames, their contacts, what they share with
// each other and the links they make.

import { type Language, SOURCE_LANGUAGE } from './language.ts'
import type { CrabWears } from './look.ts'
import type { AccessView, ConversationView } from './protocol.ts'

/** Someone as others see them. Their address is never here. */
export type PersonView = {
  readonly id: string
  readonly name: string
  /** The name they are found by, without its `@`; `null` for a guest. */
  readonly username: string | null
  /** They have no account: a link brought them. */
  readonly guest?: true
  /** They have Wica open now. */
  readonly here?: true
}

/** What someone is to the person who reads it. */
export type RelationView = {
  readonly contact: boolean
  /** The person asked them, and they did not accept. */
  readonly asked: boolean
  /** They ask the person. */
  readonly asks: boolean
  readonly blocked: boolean
}

export type PersonPageView = PersonView & RelationView

export type ContactsView = {
  readonly contacts: readonly PersonView[]
  readonly asked: readonly PersonView[]
  readonly asks: readonly PersonView[]
  readonly blocked: readonly PersonView[]
}

export type ShareLevel = 'see' | 'use' | 'manage'
export type LinkLevel = 'see' | 'use'

/** A link that opens a Wicamarade or a channel, with how many people came by it. */
export type RoomLinkView = {
  readonly id: string
  /** What its address ends with. */
  readonly token: string
  readonly level: LinkLevel
  readonly by: string
  readonly since: string
  readonly people: number
  /** The bank that pays for what they ask there; `null` once it is gone. Absent, its owner pays. */
  readonly bank?: string | null
}

/** What a link can open. */
export type LinkedKind = LinkOpenedView['kind']

/** What opening a link leads to. */
export type LinkOpenedView = { readonly kind: 'agent' | 'channel' | 'bank'; readonly id: string }

/** A link that gives a copy of a Wicamarade (ADR 0109), with everything that leaves by it. */
export type CopyLinkView = {
  readonly id: string
  /** What its address ends with. */
  readonly token: string
  /** The Wicamarade it was made from. */
  readonly agent: string
  readonly name: string
  readonly about: string
  readonly instructions: string
  readonly needs: readonly string[]
  readonly since: string
}

export type CopyLinksView = { readonly links: readonly CopyLinkView[] }

/** What the person lets leave by a link that gives a copy. */
export type CopyLinkBody = {
  readonly name: string
  /** What it is for, in one sentence. */
  readonly about?: string
  /** The whole text a copy starts with; empty for none. */
  readonly instructions: string
  /** The names of the services it works better with, among those it uses; absent, all of them. */
  readonly needs?: readonly string[]
}

/** What a link that gives a copy holds, as whoever opens it reads it. */
export type CopyOfferView = {
  readonly name: string
  readonly about: string
  readonly instructions: string
  readonly needs: readonly string[]
  /** Who gives it. */
  readonly by: { readonly name: string; readonly username: string | null }
  /** Whether the reader gives it. */
  readonly mine: boolean
  /** The skills it uses that the reader may use too, by name. */
  readonly skills: readonly string[]
  /** Whether the reader may make their copy now: not while they are not signed in. */
  readonly takes: boolean
}

/** What a Wicamarade can reach, as whoever shares it is told before they do. */
export type ReachView = {
  /** The services and the machines it was given, by name; `null` for every one of its person's. */
  readonly tools: readonly string[] | null
  /** It acts without asking its person first. */
  readonly yolo: boolean
}

/** Who a thing is shared with, as whoever may share it reads it. */
export type SharedAccessView = {
  readonly name: string
  readonly access: readonly AccessView[]
  /** The people these accesses name. */
  readonly people: readonly PersonView[]
  readonly links: readonly RoomLinkView[]
  /** What it can reach; `null` for what has no reach of its own. */
  readonly reach: ReachView | null
}

/** A Wicamarade or a channel that several people have, or that somebody shares with the person. */
export type SharedRoomView = {
  readonly id: string
  readonly kind: 'agent' | 'channel'
  readonly owner: string
  /** How far it is shared with the person; `null` when it is theirs. */
  readonly level: ShareLevel | null
  /** Everyone else who has it, its owner first; those who came by a link are not named here. */
  readonly people: readonly string[]
  /** Those the person themselves gave it to, by name. */
  readonly gave: readonly string[]
  /** How many came by a link. */
  readonly guests: number
  /** Whether a link opens it now. */
  readonly link: boolean
  /** The Wicamarades of a channel; the one itself for another room. */
  readonly agents: readonly string[]
  /** Those of a channel at work in it now. */
  readonly working?: readonly string[]
  /** The room, when it is not the person's: their own list does not hold it. */
  readonly room?: ConversationView
  /** Who gave it to the person and when, for what somebody shares with them by name. */
  readonly given?: { readonly by: string | null; readonly at: string }
}

/** What the Wicamarades of a channel do in it now, for whoever reads it. */
export type ChannelNowView = {
  readonly working: readonly string[]
  /** Those whose request waits for the person each one belongs to. */
  readonly waiting: readonly string[]
  /**
   * The one asked for the card of a Wiconseil cannot be reached (ADR 0107), so nothing says whether it
   * writes it: the card can be asked for again an hour after that.
   */
  readonly cardHeld?: true
}

/** Everyone and everything of others around the person, which no list of theirs holds. */
export type AroundView = {
  readonly me: PersonView
  readonly people: readonly PersonView[]
  /** The Wicamarades met in these rooms, with whose they are. */
  readonly agents: readonly {
    readonly id: string
    readonly name: string
    readonly owner: string
    /** What its crab wears (ADR 0108); left out when nobody dressed it. */
    readonly wears?: CrabWears
  }[]
  readonly rooms: readonly SharedRoomView[]
  readonly contacts: readonly string[]
  readonly asked: readonly string[]
  readonly asks: readonly string[]
  readonly blocked: readonly string[]
}

const listWords = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * What sharing a room gives, in the words its owner reads before they do it: everything the other
 * one can read, and what they can have it do. A channel has no reach of its own. `who` is said in
 * `language` already.
 */
export function sharingWords(
  who: string,
  name: string,
  level: ShareLevel,
  reach: ReachView | null,
  language: Language = SOURCE_LANGUAGE,
): string {
  if (language === 'fr') return sharingInFrench(who, name, level, reach)
  const reads =
    reach === null
      ? `${who} can read all of ${name}, old messages too`
      : `${who} can read every conversation of ${name}, old ones too, and all it knows`
  if (level === 'see') return `${reads}, but not write there.`
  const settles =
    level === 'manage' ? ['change its settings', 'agree to what it asks', 'share it'] : []
  if (reach === null)
    return `${reads}. They can ${listWords(['write there', 'wake its Wicamarades with all their tools', ...settles])}.`
  const { tools, yolo } = reach
  const uses =
    tools === null
      ? ['have it use all your tools']
      : tools.length === 0
        ? []
        : [
            `have it use ${listWords([
              ...tools.slice(0, 4),
              ...(tools.length > 4 ? [`${tools.length - 4} more`] : []),
            ])}`,
          ]
  const alone = yolo ? ` ${name} acts without asking you, so it does what they ask at once.` : ''
  return `${reads}. They can ${listWords(['talk to it', ...uses, ...settles])}. It can repeat your personal notes.${alone}`
}

const listInFrench = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`

/** `sharingWords` in French, which says each thing the English says. */
function sharingInFrench(
  who: string,
  name: string,
  level: ShareLevel,
  reach: ReachView | null,
): string {
  const starts = `${who.charAt(0).toUpperCase()}${who.slice(1)}`
  const reads =
    reach === null
      ? `${starts} peut lire tout ${name}, même les anciens messages`
      : `${starts} peut lire toutes les conversations de ${name}, même les anciennes, et tout ce qu’il sait`
  if (level === 'see') return `${reads}, mais ne peut pas y écrire.`
  const settles =
    level === 'manage'
      ? ['changer ses réglages', 'donner son accord à ce qu’il demande', 'le partager']
      : []
  if (reach === null)
    return `${reads}. Cette personne peut ${listInFrench(['y écrire', 'réveiller ses Wicamarades avec tous leurs outils', ...settles])}.`
  const { tools, yolo } = reach
  const more = (tools?.length ?? 0) - 4
  const uses =
    tools === null
      ? ['lui faire utiliser tous tes outils']
      : tools.length === 0
        ? []
        : [
            `lui faire utiliser ${listInFrench([
              ...tools.slice(0, 4),
              ...(more > 0 ? [`${more} ${more === 1 ? 'autre' : 'autres'}`] : []),
            ])}`,
          ]
  const alone = yolo
    ? ` ${name} agit sans te demander, donc il fait tout de suite ce que cette personne demande.`
    : ''
  return `${reads}. Cette personne peut ${listInFrench(['lui parler', ...uses, ...settles])}. Il peut répéter tes notes personnelles.${alone}`
}
