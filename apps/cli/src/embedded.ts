// The files a compiled `wica` carries inside itself, so that one file runs everywhere: Wica's
// SQLite migrations and the interface's web build, each by its path in its folder, as the path of
// the copy inside the program. In the sources this is `null`, and the files are read from the
// repository. The build of the program (scripts/build.ts) replaces this module.

export type EmbeddedFiles = Readonly<Record<string, string>>

export type Embedded = {
  readonly migrations: EmbeddedFiles
  readonly web: EmbeddedFiles
}

export const embedded: Embedded | null = null
