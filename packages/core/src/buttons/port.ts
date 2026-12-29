// The buttons of a person (ADR 0091): a request they often make to a room, sent at one press. This
// is the contract of their storage. A button belongs to one person, whoever else is in the room.

import type { Result } from '../result.ts'

/** A button of a person. */
export type OwnButton = {
  readonly id: string
  /** The room its request goes to: an agent, or a conversation without one. */
  readonly room: string
  readonly name: string
  /** The message it sends. */
  readonly text: string
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of the buttons of people. On failure nothing has changed. */
export interface ButtonStore {
  /** The buttons of the person, in the order they were made. */
  of(personId: string): Promise<Result<readonly OwnButton[], StorageUnavailable>>
  /** Adds a button, unless the person has `most` already, which answers false. */
  add(
    personId: string,
    button: OwnButton,
    at: Date,
    most: number,
  ): Promise<Result<boolean, StorageUnavailable>>
  /** Changes a button of the person; false when they have no such button. */
  change(
    personId: string,
    id: string,
    to: Pick<OwnButton, 'name' | 'text'>,
  ): Promise<Result<boolean, StorageUnavailable>>
  /** Removes a button of the person; false when they have no such button. */
  remove(personId: string, id: string): Promise<Result<boolean, StorageUnavailable>>
  /** Removes the buttons of everyone that lead to these rooms, which are being erased. */
  forgetRooms(rooms: readonly string[]): Promise<Result<void, StorageUnavailable>>
}
