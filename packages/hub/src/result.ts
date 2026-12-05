/**
 * The outcome of a port operation. A port returns its failures as values, each with a `_tag`
 * from the closed set its port declares, so a caller checks every failure it can receive.
 */
export type Result<A, E extends { readonly _tag: string }> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: E }

export const ok = <A>(value: A): { readonly ok: true; readonly value: A } => ({ ok: true, value })

export const fail = <E extends { readonly _tag: string }>(
  failure: E,
): { readonly ok: false; readonly failure: E } => ({ ok: false, failure })
