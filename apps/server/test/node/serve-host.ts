// Run by Node: the server of Wica's Node entry, over an app that answers with the size of what it
// receives, reading at once, or after a pause under `/late`.

import { serveNode } from '../../src/node/serve.ts'

const server = serveNode(
  async (request) => {
    if (new URL(request.url).pathname === '/late')
      await new Promise((resolve) => setTimeout(resolve, 1500))
    return new Response(String((await request.arrayBuffer()).byteLength))
  },
  0,
  Number(process.argv[2]),
)
server.on('listening', () => console.log((server.address() as { port: number }).port))
// The test closes this input when it ends.
process.stdin.resume().on('end', () => process.exit(0))
