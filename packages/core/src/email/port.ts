// Sending email (ADR 0021): Wica's sign-in links, address confirmations, word of a password or a
// passkey that changed, and notifications all leave through one sender, which an administrator sets.
// Each provider is an adapter: SMTP, Cloudflare's email service, and any other provider later.

import type { Result } from '../result.ts'

/** A plain-text email to one person. The sender's address is the adapter's, set by an administrator. */
export type Email = {
  /** One address, such as `ada@example.org`. */
  readonly to: string
  /** One line; line breaks in it are sent as spaces. */
  readonly subject: string
  readonly text: string
}

export type EmailFailure =
  /** The recipient is not one address, such as an empty one or a list: nothing was sent. */
  | { readonly _tag: 'InvalidRecipient'; readonly to: string }
  /**
   * The provider did not take the email, because it could not be reached, refused the sender's
   * credentials or refused the message. Nothing is known to be sent.
   */
  | { readonly _tag: 'EmailUnavailable'; readonly cause: unknown }

/** Hands emails to the instance's provider. A success means the provider accepted the email. */
export interface EmailSender {
  /**
   * Reaches the provider and signs in to it, as before an email, and sends nothing. A success on a
   * provider that can only tell when it is given an email means nothing more than that.
   */
  check(): Promise<Result<void, Extract<EmailFailure, { _tag: 'EmailUnavailable' }>>>
  send(email: Email): Promise<Result<void, EmailFailure>>
}

/**
 * Whether `to` is one address Wica can send to: a local part, `@` and a domain, with no space,
 * comma, angle bracket or control character, which would make it a list or a header of its own.
 */
export function isOneAddress(to: string): boolean {
  return /^[^\s@,;<>"()[\]\\\p{Cc}]+@[^\s@,;<>"()[\]\\\p{Cc}]+\.[^\s@,;<>"()[\]\\\p{Cc}]+$/u.test(
    to,
  )
}

/** The subject on one line: every run of line breaks and tabs becomes one space. */
export const oneLine = (subject: string): string => subject.replace(/[\r\n\t]+/gu, ' ')
