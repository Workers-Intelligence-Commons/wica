// The server that sends emails refuses whoever opens many connections at once, and the emails with
// them. So emails leave a few at a time, and those for people Wica knows before the others, whom a
// crowd of strangers would otherwise keep waiting.

const AT_ONCE = 5

/** Runs each `work` once fewer than `atOnce` others run, those that go first before the rest. */
export function fewAtOnce(atOnce = AT_ONCE) {
  const [first, rest]: [(() => void)[], (() => void)[]] = [[], []]
  let running = 0
  return async <A>(goesFirst: boolean, work: () => Promise<A>): Promise<A> => {
    if (running >= atOnce) await new Promise<void>((go) => (goesFirst ? first : rest).push(go))
    else running++
    try {
      return await work()
    } finally {
      // Whoever waits takes the place that is left, so nobody else takes it in between.
      const next = first.shift() ?? rest.shift()
      if (next === undefined) running--
      else next()
    }
  }
}
