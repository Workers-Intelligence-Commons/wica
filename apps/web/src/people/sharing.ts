// What sharing a room gives, in the language shown and in the words its owner reads before they do it.

import {
  type ReachView,
  type ShareLevel,
  sharingWords as wordsIn,
} from '@workers-intelligence-commons/wica-client/api'
import { shownLanguage } from '../language/i18n.ts'

/** Everything the other one can read, and what they can have it do. A channel has no reach. */
export const sharingWords = (
  who: string,
  name: string,
  level: ShareLevel,
  reach: ReachView | null,
): string => wordsIn(who, name, level, reach, shownLanguage())
