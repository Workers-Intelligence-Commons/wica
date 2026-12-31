// The file of the engine of scripts, on Bun and Node.

import { fileURLToPath } from 'node:url'
// A build copies the engine beside the program and gives its path from there.
import enginePath from 'quickjs-wasi/quickjs.wasm' with { type: 'file' }

export const engineFile = enginePath.startsWith('.')
  ? fileURLToPath(new URL(enginePath, import.meta.url))
  : enginePath
