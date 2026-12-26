// The process a script of an agent runs in, on Bun and Node (ADR 0072), as Wica starts it.

import { spawn } from 'node:child_process'
import { parse } from 'node:path'
import type { ScriptProcess } from '@workers-intelligence-commons/wica/platform/scripts'

/**
 * Starts `command`, which runs `child.ts`. The process receives none of Wica's environment, and it
 * starts at the root of the disk, where no `.env` file is read in its place.
 */
export function startScriptProcess([program = '', ...args]: readonly string[]): ScriptProcess {
  const root = process.env.SystemRoot
  const child = spawn(program, args, {
    // Windows starts no program without this one.
    env: process.platform === 'win32' && root !== undefined ? { SystemRoot: root } : {},
    cwd: parse(process.execPath).root,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  child.stdout.setEncoding('utf8')
  // A process killed before it read everything breaks its pipe: `ended` already tells it.
  child.stdin.on('error', () => {})
  return {
    send: (text) => void child.stdin.write(text),
    read: (each) => void child.stdout.on('data', each),
    ended: new Promise((resolve) => {
      child.once('close', resolve)
      child.once('error', resolve)
    }),
    kill: () => void child.kill('SIGKILL'),
  }
}
