// How an administrator changes the setting that says where the files are kept (ADR 0080): on their
// way to another place.

import type { FilesSetting, S3Setting } from './port.ts'

/**
 * Whether two settings give the same address for the same bucket, whatever their keys. Two that do
 * not may still be one bucket, which only a trial shows.
 */
export const sameAddress = (a: S3Setting, b: S3Setting): boolean =>
  a.endpoint === b.endpoint && a.bucket === b.bucket

/**
 * The setting once the files go to `place`, or `undefined` while a change is under way or a place left
 * still holds copies: a file has one copy at most.
 */
export const movingTo = (
  setting: FilesSetting,
  place: string,
  at: Date,
  witness: string | null,
  service?: S3Setting,
): FilesSetting | undefined =>
  setting.next !== null || setting.former.length > 0 || place === setting.use
    ? undefined
    : {
        ...setting,
        next: place,
        since: at.toISOString(),
        problem: null,
        missing: 0,
        without: false,
        witness,
        gaveUp: null,
        services: { ...setting.services, ...(service ? { [place]: service } : {}) },
      }
