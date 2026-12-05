/**
 * The outcome of an operation that can fail in a known way. Failures are values with a `_tag` from
 * the closed set the operation declares, so a caller checks every failure it can receive.
 */
export type Result<A, E extends { readonly _tag: string }> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: E }

export const ok = <A>(value: A): { readonly ok: true; readonly value: A } => ({ ok: true, value })

export const fail = <E extends { readonly _tag: string }>(
  failure: E,
): { readonly ok: false; readonly failure: E } => ({ ok: false, failure })
