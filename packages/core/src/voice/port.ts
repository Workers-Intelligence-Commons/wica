// The voice (ADR 0103), in two parts that a provider may have one without the other: writing down
// what a person says, and saying a text. Each names its price in its own unit.

import type { Result } from '../result.ts'

/** Why a provider did not do it. Nothing was paid for `Refused`; `Lost` is a call nobody answered. */
export type VoiceFailure =
  | { readonly _tag: 'Refused'; readonly why: 'key' | 'busy' | 'other'; readonly status: number }
  | { readonly _tag: 'Lost'; readonly cause: unknown }

export interface Dictation {
  readonly model: string
  /** In dollars for a minute of recording. */
  readonly perMinute: number
  /** The words said in a recording, in the language they were said in. */
  write(
    key: string,
    recording: Uint8Array<ArrayBuffer>,
    signal: AbortSignal,
  ): Promise<Result<string, VoiceFailure>>
}

export interface Reading {
  readonly model: string
  /** In dollars for a million characters of text. */
  readonly perMillion: number
  /** The longest text said in one call, in characters. */
  readonly longest: number
  /** `text` said aloud, as MP3; `language` is the one its listener reads, such as `fr`. */
  say(
    key: string,
    text: string,
    language: string,
    signal: AbortSignal,
  ): Promise<Result<Uint8Array<ArrayBuffer>, VoiceFailure>>
}

/** A provider of voices, under the name its access to models has (ADR 0022). */
export type VoiceProvider = {
  readonly id: string
  readonly dictation: Dictation | null
  readonly reading: Reading | null
}
