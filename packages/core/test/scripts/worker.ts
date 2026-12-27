// A Worker that runs a script in the in-place engine until the script needs a reply: the test gives
// the reply by sending the run again with it, as Wica does after a pause.
import engine from 'quickjs.wasm'
import { inPlaceScripts } from '../../src/scripts/adapters/in-place/scripts.ts'
import type { ScriptCall, ScriptRun } from '../../src/scripts/port.ts'

const scripts = inPlaceScripts(() => engine as unknown as WebAssembly.Module)

export default {
  async fetch(request: Request): Promise<Response> {
    let calls: readonly ScriptCall[] = []
    const end = await scripts.run((await request.json()) as ScriptRun, async (asked) => {
      calls = asked
      return null
    })
    return Response.json(end.type === 'paused' ? { calls } : { end })
  },
}
