// What the process of a script does: it reads one script on its standard input, runs it in the
// engine, says each call on its standard output, and ends.

import { readFile } from 'node:fs/promises'
import { serveScript } from '@workers-intelligence-commons/harness/script/node/child'
import { inPlaceScripts } from '../../in-place/scripts.ts'
import { serveScripts } from '../scripts.ts'
import { engineFile } from './engine.ts'
import { OF_TURN } from './turns.ts'

const engine = async () => WebAssembly.compile(await readFile(engineFile))

export async function runScriptProcess(): Promise<void> {
  // One the harness runs, for an agent in its turn (ADR 0104).
  if (process.argv.at(-1) === OF_TURN) return serveScript()
  process.stdin.setEncoding('utf8')
  // Wica went away: nobody waits for this script any more.
  process.stdin.once('end', () => process.exit(0))
  await serveScripts(inPlaceScripts(engine), {
    read: (each) => void process.stdin.on('data', each),
    send: (text) => void process.stdout.write(text),
  })
}
