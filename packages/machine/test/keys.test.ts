import { afterAll, expect, test } from 'bun:test'
import { chmod, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileKeyStore } from '../src/keys/adapters/file.ts'
import { macKeychainKeyStore, secretToolKeyStore } from '../src/keys/adapters/keychain.ts'
import { keyStoreConformance } from '../src/keys/conformance.ts'
import { fakeMacSecurity, fakeSecretTool, missingTool } from './fakes/keychain-tools.ts'

const created: string[] = []
const tempFolder = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wica-keys-'))
  created.push(folder)
  return folder
}
afterAll(async () => {
  for (const folder of created) await rm(folder, { recursive: true, force: true })
})

keyStoreConformance({
  file: {
    open: async () => fileKeyStore(join(await tempFolder(), 'keys')),
    broken: async () => fileKeyStore('/dev/null/keys'),
  },
  'secret-tool': {
    open: async () => secretToolKeyStore(fakeSecretTool()),
    broken: async () => secretToolKeyStore(missingTool),
  },
  'macOS security': {
    open: async () => macKeychainKeyStore(fakeMacSecurity()),
    broken: async () => macKeychainKeyStore(missingTool),
  },
})

test('a key file is readable by the person alone, in a folder only they can enter', async () => {
  const folder = join(await tempFolder(), 'keys')
  await fileKeyStore(folder).put('m', new Uint8Array([1]))
  expect((await stat(folder)).mode & 0o777).toBe(0o700)
  expect((await stat(join(folder, 'm.key'))).mode & 0o777).toBe(0o600)
})

test('a key file others can read is refused, as SSH refuses one', async () => {
  const folder = join(await tempFolder(), 'keys')
  const store = fileKeyStore(folder)
  await store.put('m', new Uint8Array([1]))
  await chmod(join(folder, 'm.key'), 0o644)
  const got = await store.get('m')
  expect(got.ok ? undefined : got.failure._tag).toBe('KeyExposed')
})

test('the key never appears in the arguments of a keychain command', async () => {
  const seen: string[][] = []
  const tool = fakeSecretTool()
  const store = secretToolKeyStore(async (argv, stdin) => {
    seen.push([...argv])
    return tool(argv, stdin)
  })
  await store.put('m', new Uint8Array([104, 105, 33, 33, 33]))
  expect(seen.flat().join(' ')).not.toContain('aGkhISE')
})
