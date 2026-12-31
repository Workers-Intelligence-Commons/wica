// How a program the person connected is named in a text, such as an address or what a call keeps.

/** A program, by the API key or the OAuth client it comes in with. */
export type ProgramName =
  | { readonly kind: 'key'; readonly id: string }
  | { readonly kind: 'client'; readonly id: string }
  | { readonly kind: 'unknown' }

export const programText = (program: ProgramName): string =>
  program.kind === 'unknown' ? 'unknown' : `${program.kind}:${program.id}`

export function programNamed(text: string): ProgramName {
  const found = /^(key|client):(.+)$/su.exec(text)
  return found
    ? { kind: found[1] as 'key' | 'client', id: found[2] as string }
    : { kind: 'unknown' }
}
