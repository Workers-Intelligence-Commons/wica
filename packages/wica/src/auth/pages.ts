import { interfacePages } from '@workers-intelligence-commons/wica-client/api'

/** The pages of the interface the module sends a browser to. */
export type AuthPages = {
  /** Where a browser lands after signing in. */
  readonly home: string
  /** The sign-in page, which receives `?error=<tag>` after a failure and `?next=` to go on. */
  readonly signIn: string
  /** The page where a person approves an OAuth client, which receives `?request=<id>`. */
  readonly consent: string
}

export const defaultPages: AuthPages = {
  home: interfacePages.home,
  signIn: interfacePages.signIn,
  consent: interfacePages.consent,
}
