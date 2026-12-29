// Fetches the program that uses the applications of a computer (ADR 0095), at the one version and
// with the exact content this file names, and keeps it for the next build.

import { chmod, cp, mkdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const VERSION = '0.88.2'
/** The SHA-256 of each archive, from the `checksums.txt` of the release. */
const ARCHIVES: Readonly<Record<string, readonly [name: string, sha256: string]>> = {
  'linux-x64': [
    'linux-x86_64-cli.tar.gz',
    '95e9edf0fd2f2b64948d401a5ceb032f47c3ee0ebc5c81380613972507275cf7',
  ],
  'linux-arm64': [
    'linux-arm64-cli.tar.gz',
    '86dc3a772dca51d40403e8b61b61e80a03b055044d41722f522d9594c25ba96e',
  ],
  'darwin-x64': [
    'darwin-x86_64-cli.tar.gz',
    '3c5f0b4f6b3592513b5042c0a2ece47eb8fe8a1f464711c47c6268c39d56e58e',
  ],
  'darwin-arm64': [
    'darwin-arm64-cli.tar.gz',
    '50b4fda80fc4195ecb3ed1b58d29d737edee61519d67956c51f75bf1da91c7ff',
  ],
  'win32-x64': [
    'windows-x86_64-cli.zip',
    'dbb712638e5512342bdb3af19245c4cf9ad84c451383a37d87df609606222708',
  ],
  'win32-arm64': [
    'windows-arm64-cli.zip',
    '6f031a999c4018067c6db029703893c90412f57aab0d4530a9b5fafea7bd8a43',
  ],
}

const cache = join(
  process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache'),
  'wica-build',
  `cua-driver-${VERSION}`,
)

/** Puts the program for `system`, such as `linux-x64`, in `folder` with its licences. */
export async function computerDriver(system: string, folder: string): Promise<void> {
  const archive = ARCHIVES[system]
  if (archive === undefined) throw new Error(`Nothing uses the applications of ${system}`)
  const [name, sha256] = archive
  const file = `cua-driver-rs-${VERSION}-${name}`
  const kept = join(cache, file)
  const isRight = async () =>
    (await Bun.file(kept).exists()) &&
    new Bun.CryptoHasher('sha256').update(await Bun.file(kept).arrayBuffer()).digest('hex') ===
      sha256
  if (!(await isRight())) {
    const url = `https://github.com/trycua/cua/releases/download/cua-driver-rs-v${VERSION}/${file}`
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    await mkdir(cache, { recursive: true })
    await Bun.write(`${kept}.part`, response)
    await rename(`${kept}.part`, kept)
    if (!(await isRight())) {
      await rm(kept)
      throw new Error(`${file} is not the file this build expects: it was not kept`)
    }
  }
  const opened = join(cache, system)
  await rm(opened, { recursive: true, force: true })
  await mkdir(opened, { recursive: true })
  const command = file.endsWith('.zip')
    ? ['unzip', '-q', kept, '-d', opened]
    : ['tar', '-xzf', kept, '-C', opened]
  if ((await Bun.spawn(command, { stdio: ['ignore', 'inherit', 'inherit'] }).exited) !== 0)
    throw new Error(`${file} could not be opened`)
  await mkdir(folder, { recursive: true })
  const program = system.startsWith('win32') ? 'cua-driver.exe' : 'cua-driver'
  for (const it of [program, 'LICENSE', 'THIRD_PARTY_NOTICES.md'])
    await cp(join(opened, it), join(folder, it))
  await chmod(join(folder, program), 0o755)
}
