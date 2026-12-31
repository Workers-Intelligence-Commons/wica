// The connection of this computer to a Wica elsewhere: it pairs with it once the person approves
// (ADR 0012), then stays connected, and answers its agents within the settings of this computer.

import { hostname } from 'node:os'
import {
  attachSocketPath,
  describeMachine,
  keyStores,
  type MachineOffer,
  pair,
  readState,
  type RunningMachine,
  startMachine,
  systemKeychain,
} from '@workers-intelligence-commons/wica-machine'
import {
  claimPidFile,
  connectionLine,
  listenFailure,
  pairingFailure,
  settingsWriteFailure,
  startFailure,
  SUITES,
} from '@workers-intelligence-commons/wica-machine/programs'
import { desktopPaths } from '../paths.ts'
import type { EngineConfig, EngineFailure } from './port.ts'
import type { Engine, EngineOutput } from './engine.ts'

const originOf = (address: string) => new URL(address).origin

export async function runElsewhere(
  config: EngineConfig & { readonly wica: { readonly kind: 'elsewhere'; readonly url: string } },
  out: EngineOutput,
): Promise<{ ok: true; value: Engine } | { ok: false; failure: EngineFailure }> {
  const paths = desktopPaths(config.env, config.home)
  const { url } = config.wica
  const keychain = config.keychain ? systemKeychain() : null
  // One program of this computer at a time answers for the machine it is.
  const claim = await claimPidFile(paths.machinePid)
  if (!claim.ok) return { ok: false, failure: { _tag: 'OtherRuns', pid: claim.pid } }
  out.ready({ launch: null, copy: null })

  let machine: RunningMachine | null = null
  let offer: MachineOffer | null = null
  let pairing: AbortController | null = null
  let stopped = false

  async function connect(): Promise<void> {
    const state = await readState(paths.machine.state)
    if (!state.ok)
      return out.link({ state: 'disconnected', why: startFailure(state.failure) }, null)
    if (state.value === null || originOf(state.value.wica) !== originOf(url))
      return out.link({ state: 'unpaired', why: null }, null)
    out.link({ state: 'connecting' }, state.value.machineId)
    const { machineId } = state.value
    const started = await startMachine({
      env: config.env,
      home: config.home,
      suites: SUITES,
      keychain,
      ...(config.computerDriver ? { computerDriver: config.computerDriver } : {}),
      ...out.questions,
      notify: out.notify,
      onSettingsFailure: (failure) => out.log(settingsWriteFailure(failure)),
      attachPath: attachSocketPath(paths.machine.state),
      onListenFailure: (failure) => out.log(listenFailure(failure)),
      onEvent: (event) => {
        const line = connectionLine(event, url)
        if (line !== null) out.log(line)
        if (event.type === 'connected') out.link({ state: 'connected' }, machineId)
        if (event.type === 'disconnected')
          out.link({ state: 'disconnected', why: line ?? '' }, machineId)
        if (event.type === 'refused')
          out.link(
            event.reason === 'unknown-machine' || event.reason === 'bad-signature'
              ? { state: 'unpaired', why: 'It no longer knows this computer.' }
              : { state: 'disconnected', why: line ?? '' },
            null,
          )
      },
    })
    if (!started.ok)
      return out.link({ state: 'disconnected', why: startFailure(started.failure) }, null)
    if (stopped) return started.value.stop()
    machine = started.value
    offer = machine.offer
    out.offer(offer.view())
  }

  async function pairAgain(): Promise<void> {
    if (pairing !== null) return
    const asked = new AbortController()
    pairing = asked
    try {
      await machine?.stop()
      machine = null
      const paired = await pair({
        wica: url,
        name: hostname(),
        description: await describeMachine(),
        suites: SUITES,
        keyStores: keyStores(paths.machine.keys, keychain).preferred,
        statePath: paths.machine.state,
        show: ({ code, url: at }) => out.link({ state: 'code', code, url: at }, null),
        signal: asked.signal,
      })
      if (stopped) return
      if (paired.ok) await connect()
      else {
        const why = pairingFailure(
          paired.failure,
          url,
          paths.machine.state,
          'connect this computer again',
        )
        out.log(why)
        out.link({ state: 'unpaired', why }, null)
      }
    } finally {
      pairing = null
    }
  }

  await connect()
  return {
    ok: true,
    value: {
      offer: () => offer,
      pair: () => void pairAgain(),
      async stop() {
        stopped = true
        pairing?.abort()
        await machine?.stop()
        await claim.release()
      },
    },
  }
}
