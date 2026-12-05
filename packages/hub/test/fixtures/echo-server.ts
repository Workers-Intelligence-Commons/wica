// A Local server for the tests: an MCP server over stdio with one tool that echoes its input.
import { Server } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

const server = new Server({ name: 'echo', version: '0.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler('tools/list', async () => ({
  tools: [
    {
      name: 'echo',
      description: 'Echoes its text.',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    },
  ],
}))
server.setRequestHandler('tools/call', async (request) => ({
  content: [{ type: 'text', text: `echo: ${String(request.params.arguments?.text)}` }],
}))
await server.connect(new StdioServerTransport())
