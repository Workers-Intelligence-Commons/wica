import { createCliRenderer } from '@opentui/core'
import type { Computer } from '../commands.ts'
import { screens } from './screens.ts'
import { stage } from './stage.ts'

/** Opens the screens on this terminal, and returns the exit code once the person leaves them. */
export async function openScreens(computer: Computer, stopped: Promise<void>): Promise<number> {
  const left = Promise.withResolvers<void>()
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    // The signals end the screens through `stopped`, which stops the connection first.
    exitSignals: [],
    onDestroy: () => left.resolve(),
  })
  renderer.keyInput.on('keypress', (key) => {
    if (key.ctrl && key.name === 'c') left.resolve()
  })
  void stopped.then(() => left.resolve())
  const said: string[] = []
  const shown = screens(computer, stage(renderer), (line) => said.push(line))
  try {
    await Promise.race([shown.done, left.promise])
  } finally {
    await shown.stop()
    renderer.destroy()
  }
  // What went wrong stays readable once the screens are gone.
  for (const line of said) console.error(line)
  return 0
}
