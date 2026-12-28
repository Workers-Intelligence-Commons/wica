// What whoever deploys Wica on Cloudflare runs from their own computer when nobody can administer it
// or come in any more, as `node main.js` does on the other servers (ADR 0040, 0081). A Worker runs
// no command, so this one reaches its D1 database through Wrangler, with the account Wrangler is
// signed in with, and reads the address of Wica in the same configuration as the deploy.

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  giveSignInLink,
  grantAdministrator,
  type Said,
} from '@workers-intelligence-commons/wica-core/platform/administrators'
import {
  createSecrets,
  environmentMasterKey,
} from '@workers-intelligence-commons/wica-core/platform/secrets'
import { createInstanceSettings } from '@workers-intelligence-commons/wica-core/platform/settings'
import { chosenSignIn } from '@workers-intelligence-commons/wica-core/platform/sign-in'
import { sqlitePorts } from '@workers-intelligence-commons/wica-core/platform/sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { drizzle } from 'drizzle-orm/d1'
import { getPlatformProxy, unstable_readConfig } from 'wrangler'

const USAGE = [
  'Usage: bun apps/server/src/rescue/cloudflare.ts admin grant <email or account id>',
  '       bun apps/server/src/rescue/cloudflare.ts sign-in link <email or account id>',
  '--local acts on the database of `wrangler dev`, and --config <file> reads another configuration.',
].join('\n')

const CONFIG = fileURLToPath(
  new URL('../../../../packaging/cloudflare/wrangler.jsonc', import.meta.url),
)
const now = () => new Date()

/** Runs one command on the database of the deploy that `config` describes. */
export async function rescue(
  [command, action, who]: readonly string[],
  { config, local }: { readonly config: string; readonly local: boolean },
): Promise<Said> {
  const asked = `${command} ${action}`
  if (!who || !['admin grant', 'sign-in link'].includes(asked)) return { ok: false, line: USAGE }
  const { d1_databases, vars, name } = unstable_readConfig({ config })
  const database = d1_databases.find(({ binding }) => binding === 'DB')
  if (database === undefined) return { ok: false, line: `${config} names no database DB.` }
  const url = String(vars.WICA_URL ?? '')
  if (asked === 'sign-in link' && !URL.canParse(url))
    return {
      ok: false,
      line: `WICA_URL is empty in ${config}. Write the address of Wica there, which the link leads to.`,
    }
  // The database alone: the Worker, its objects and its files stay out of it.
  const folder = await mkdtemp(join(tmpdir(), 'wica-rescue-'))
  try {
    const alone = join(folder, 'wrangler.json')
    const bound = { ...database, migrations_dir: undefined, remote: !local }
    await writeFile(
      alone,
      JSON.stringify({ name, compatibility_date: '2026-12-01', d1_databases: [bound] }),
    )
    const proxy = await getPlatformProxy<{ DB: D1Database }>({
      configPath: alone,
      persist: { path: join(dirname(config), '.wrangler/state/v3') },
    })
    try {
      const ports = sqlitePorts(drizzle(proxy.env.DB))
      const stores = { ...ports.auth, orgs: ports.orgs }
      if (asked === 'admin grant') return await grantAdministrator(stores, who)
      return await giveSignInLink(
        stores,
        who,
        await chosenSignIn(
          vars.WICA_SIGN_IN === 'sso'
            ? { way: 'sso', url: String(vars.WICA_SSO_URL ?? ''), clientId: '', clientSecret: '' }
            : { way: 'wica' },
          {
            stores: ports.auth,
            // No secret is read here, so the key of the deploy stays where it is.
            secrets: createSecrets({
              store: ports.secrets,
              masterKey: environmentMasterKey({ current: btoa('0'.repeat(32)) }),
              now,
            }),
            now,
            wicaUrl: url,
            interfaceAddress: String(vars.WICA_INTERFACE_URL ?? ''),
            email: () => null,
            directory: () => null,
            orgs: ports.orgs,
            settings: createInstanceSettings({ store: ports.settings, now }),
          },
        ),
      )
    } finally {
      await proxy.dispose()
    }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const given = process.argv.slice(2)
  const local = given.includes('--local')
  const at = given.indexOf('--config')
  const config = at === -1 ? CONFIG : (given[at + 1] ?? CONFIG)
  const words = given.filter(
    (it, i) => it !== '--local' && (at === -1 || (i !== at && i !== at + 1)),
  )
  const said = await rescue(words, { config, local })
  console.log(said.line)
  process.exit(said.ok ? 0 : 1)
}
