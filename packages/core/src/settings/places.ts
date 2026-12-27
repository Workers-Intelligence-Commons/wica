// How an administrator changes the setting that says where the files are kept (ADR 0080): on their
// way to another place, and given up.

import type { FilesSetting, S3Setting } from './port.ts'

/** Whether two settings name the same bucket, whatever their keys. */
export const sameBucket = (a: S3Setting, b: S3Setting): boolean =>
  a.endpoint === b.endpoint && a.bucket === b.bucket

/**
 * The setting once the files go to `place`, or `undefined` while a change is under way or a place left
 * still holds copies: a file has one copy at most.
 */
export const movingTo = (
  setting: FilesSetting,
  place: string,
  at: Date,
  service?: S3Setting,
): FilesSetting | undefined =>
  setting.next !== null || setting.former.length > 0 || place === setting.use
    ? undefined
    : {
        ...setting,
        next: place,
        since: at.toISOString(),
        problem: null,
        services: { ...setting.services, ...(service ? { [place]: service } : {}) },
      }

/** The setting once the change under way is given up: the place in use stays, the copies go. */
export const stopped = (setting: FilesSetting, at: Date): FilesSetting | undefined =>
  setting.next === null
    ? undefined
    : {
        ...setting,
        next: null,
        former: [...setting.former, setting.next],
        since: at.toISOString(),
        problem: null,
      }
