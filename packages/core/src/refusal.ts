import type { ApiErrorTag } from '@workers-intelligence-commons/wica-client/api'

/** Why a service did not do what it was asked: a tag of the API, and a reason a person reads. */
export class Refusal {
  readonly error: ApiErrorTag
  readonly reason?: string
  constructor(error: ApiErrorTag, reason?: string) {
    this.error = error
    if (reason !== undefined) this.reason = reason
  }
}
