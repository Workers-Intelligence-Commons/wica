// The engine of scripts in this process, for the tests (ADR 0072).

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { inPlaceScripts } from '../../src/scripts/adapters/in-place/scripts.ts'

export const wasm = readFile(fileURLToPath(import.meta.resolve('quickjs-wasi/quickjs.wasm')))
const compiled = wasm.then((bytes) => WebAssembly.compile(bytes))

export const scriptsHere = () => inPlaceScripts(() => compiled)
