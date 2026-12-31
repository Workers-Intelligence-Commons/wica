import type { AccessEnded } from '../auth/ended.ts'
import { accessTopic } from '../auth/port.ts'
import { THINGS_RIGHTS } from '../authz/port.ts'
import type { Wake } from '../sync/port.ts'

/**
 * Has the streams that `wake` reaches look at once whether the access of their reader ended, and
 * the calls that run whether what pays for them still does: it may be a key of that person's.
 */
export const accessEndedOn =
  (wake: Wake): AccessEnded =>
  (personId) =>
    Promise.all(
      [accessTopic(personId), THINGS_RIGHTS].map((topic) => wake.notify(topic, { kind: 'rights' })),
    )
