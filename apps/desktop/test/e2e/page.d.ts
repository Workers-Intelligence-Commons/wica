// What the functions given to a page find in it. The library of the page's types clashes with the
// streams of Bun's, which every other line of the trial uses.

/* oxlint-disable typescript/no-explicit-any */
declare const document: any
declare const location: any
declare const open: any
declare const Image: any
declare const Notification: any
interface Navigator {
  readonly geolocation: any
  readonly mediaDevices: any
  readonly clipboard: any
  readonly sendBeacon: any
}
