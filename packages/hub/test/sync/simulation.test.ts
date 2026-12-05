// The deterministic simulation of ADR 0011. `SYNC_SEEDS=n` runs n seeds (default 30);
// `SYNC_SEED=s` replays seed s alone and prints its trace.
import { describe, expect, test } from 'bun:test'
import { runScenario } from './simulation/scenario.ts'

const replay = process.env.SYNC_SEED
const seeds =
  replay === undefined
    ? Array.from({ length: Number(process.env.SYNC_SEEDS ?? 30) }, (_, i) => i + 1)
    : [Number(replay)]

describe('the sync simulation', () => {
  for (const seed of seeds) {
    test(`seed ${seed}: every client ends with the hub's state`, async () => {
      const { trace, failures } = await runScenario(seed)
      if (replay !== undefined) console.log(trace.join('\n'))
      if (failures.length > 0)
        console.log(
          `seed ${seed} failed; replay it with SYNC_SEED=${seed} bun test packages/hub/test/sync/simulation.test.ts\n` +
            trace.slice(-30).join('\n'),
        )
      expect(failures).toEqual([])
    }, 60_000)
  }

  test('a seed replays the same run', async () => {
    const first = await runScenario(7)
    const second = await runScenario(7)
    expect(second.trace).toEqual(first.trace)
    expect(second.failures).toEqual(first.failures)
  }, 60_000)
})
