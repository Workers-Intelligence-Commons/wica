// The Miniflare instances the tests start, each with its workerd process, which the run stops once
// its last test ended: a process left behind would outlive the run.

const running = new Set<() => Promise<void>>()

/** Stops `miniflare` with the run. */
export function stopWithRun<M extends { dispose(): Promise<void> }>(miniflare: M): M {
  running.add(() => miniflare.dispose())
  return miniflare
}

/** Stops every instance started. */
export async function stopMiniflares(): Promise<void> {
  const stops = [...running]
  running.clear()
  await Promise.allSettled(stops.map((stop) => stop()))
}
