// The English texts of the interface, which every other language translates (ADR 0098).

import { common } from './common.ts'
import { composer } from './composer.ts'
import { connectors } from './connectors.ts'
import { conversation } from './conversation.ts'
import { explain } from './explain.ts'
import { failures } from './failures.ts'
import { hall } from './hall.ts'
import { instance } from './instance.ts'
import { look } from './look.ts'
import { machines } from './machines.ts'
import { models } from './models.ts'
import { notifications } from './notifications.ts'
import { pages } from './pages.ts'
import { people } from './people.ts'
import { planned } from './planned.ts'
import { rooms } from './rooms.ts'
import { settings } from './settings.ts'
import { setup } from './setup.ts'
import { shelf } from './shelf.ts'
import { shell } from './shell.ts'
import { signing } from './signing.ts'
import { spending } from './spending.ts'
import { steps } from './steps.ts'
import { trash } from './trash.ts'
import { wiconseil } from './wiconseil.ts'

export const en = {
  common,
  failures,
  shell,
  hall,
  rooms,
  planned,
  conversation,
  steps,
  composer,
  shelf,
  pages,
  settings,
  connectors,
  models,
  look,
  machines,
  instance,
  people,
  spending,
  signing,
  setup,
  trash,
  notifications,
  explain,
  wiconseil,
} as const
