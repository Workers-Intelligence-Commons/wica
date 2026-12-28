import type { AccessEnded } from '../auth/ended.ts'
import { accessTopic } from '../auth/port.ts'
import type { Wake } from '../sync/port.ts'

/** Has the streams that `wake` reaches look at once whether the access of their reader ended. */
export const accessEndedOn =
  (wake: Wake): AccessEnded =>
  (personId) =>
    wake.notify(accessTopic(personId), { kind: 'rights' })
