// What the Node entry of Wica starts from: its environment variables, checked together (ADR 0080),
// and what its image fixes.

import type {
  ReadVariables,
  Variables,
} from '@workers-intelligence-commons/wica-core/platform/variables'

/** Where the image of Wica holds what the server reads and keeps, as its Dockerfile makes them. */
export const IMAGE = {
  /** The folder of Wica's Postgres migrations. */
  migrations: '/app/migrations',
  /** The folder of the files while no S3 service keeps them, a volume that lasts. */
  files: '/data/files',
} as const

export type NodeConfig = Omit<ReadVariables, 'databaseUrl' | 'port'> & {
  /** Every variable, from which Wica turns on its ways to sign in and SCIM. */
  readonly variables: Variables
  /**
   * The Test provider calls the tool a message names, so that a test picks it: the argument
   * `--test-tools`, which only the end-to-end suite gives.
   */
  readonly testTools?: boolean
}
