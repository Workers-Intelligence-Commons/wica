// Run by `miniflare.test.ts`: starts Miniflare and stays, until it is killed.

import { startMiniflare } from './miniflare.ts'

const contents = 'export default { fetch: () => new Response() }'
const miniflare = startMiniflare({
  workers: [
    {
      config: {
        name: 'left',
        compatibilityDate: '2026-01-01',
        manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents } } },
        env: {},
      },
    },
  ],
})
await miniflare.ready
console.log('ready')
setInterval(() => undefined, 1000)
