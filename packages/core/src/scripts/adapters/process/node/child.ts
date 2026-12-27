// What the process of a script does: it reads one script on its standard input, runs it in the
// engine, says each call on its standard output, and ends.

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { inPlaceScripts } from '../../in-place/scripts.ts'
import { serveScripts } from '../scripts.ts'
// A build copies the engine beside the program and gives its path from there.
import enginePath from 'quickjs-wasi/quickjs.wasm' with { type: 'file' }

const engine = async () => {
  const path = enginePath.startsWith('.')
    ? fileURLToPath(new URL(enginePath, import.meta.url))
    : enginePath
  return WebAssembly.compile(await readFile(path))
}

export async function runScriptProcess(): Promise<void> {
  process.stdin.setEncoding('utf8')
  // Wica went away: nobody waits for this script any more.
  process.stdin.once('end', () => process.exit(0))
  await serveScripts(inPlaceScripts(engine), {
    read: (each) => void process.stdin.on('data', each),
    send: (text) => void process.stdout.write(text),
  })
}
