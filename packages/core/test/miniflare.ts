// The Miniflare instances the tests start, each with its workerd process, which the run stops once
// its last test ended: a process left behind would outlive the run. The run that a signal kills, or
// that starts elsewhere than at the root, where this file is preloaded, stops none: `workerd.sh`
// then ends each process.

import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Miniflare, type MiniflareOptions } from 'miniflare'

const running = new Set<() => Promise<void>>()

if (process.platform !== 'win32') {
  const fromMiniflare = createRequire(import.meta.resolve('miniflare'))
  process.env['WICA_TEST_WORKERD'] ??= (fromMiniflare('workerd') as { default: string }).default
  process.env['MINIFLARE_WORKERD_PATH'] = fileURLToPath(new URL('./workerd.sh', import.meta.url))
}

/** Starts Miniflare, which stops with the run. */
export function startMiniflare(options: MiniflareOptions): Miniflare {
  const miniflare = new Miniflare(options)
  running.add(() => miniflare.dispose())
  return miniflare
}

/** Stops every instance started. */
export async function stopMiniflares(): Promise<void> {
  const stops = [...running]
  running.clear()
  await Promise.allSettled(stops.map((stop) => stop()))
}
