// How an administrator changes the setting that says where the files are kept (ADR 0080): on their
// way to another place, or without a service that stopped for good.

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
        gaveUp: null,
        services: { ...setting.services, ...(service ? { [place]: service } : {}) },
        marks: { ...setting.marks, ...(witness === null ? {} : { [place]: witness }) },
        // A service that was left is used again.
        left: setting.left.filter((it) => it.place !== place),
      }

/**
 * The setting once the service in use is left although it may have files that no other place has:
 * they are kept in `to` from now on. Nothing is removed from the service, and it is remembered
 * without its secret key, so that a return to it finds its files again.
 */
export function leftBehind(setting: FilesSetting, to: string, at: Date): FilesSetting | undefined {
  const { use } = setting
  const { [use]: service, ...services } = setting.services
  const { [use]: mark, ...marks } = setting.marks
  if (service === undefined || use === to) return undefined
  const { secretAccessKey: _secret, ...remembered } = service
  return {
    ...setting,
    use: to,
    next: null,
    former: setting.former.filter((it) => it !== to),
    services,
    marks,
    since: at.toISOString(),
    problem: null,
    missing: 0,
    without: false,
    gaveUp: null,
    left: [...setting.left, { ...remembered, place: use, mark: mark ?? null }],
  }
}
