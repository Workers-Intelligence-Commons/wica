// Writes the server's address into the exported page (ADR 0042): on the official instance the
// interface is served from wica.app/space and the server lives at api.wica.app, so the page names it
// in a `<meta>` tag, which the interface reads before it calls anything. Without `WICA_SERVER_URL`,
// the page names none, and the origin that serves it is the server.

import { serverAddressSetting } from '../app.config.ts'
import { out } from './out.ts'

const address = serverAddressSetting(process.env['WICA_SERVER_URL'])
if (address !== '') {
  const page = out('index.html')
  const html = await Bun.file(page).text()
  await Bun.write(
    page,
    html.replace('</head>', `  <meta name="wica-server" content="${address}" />\n  </head>`),
  )
}
