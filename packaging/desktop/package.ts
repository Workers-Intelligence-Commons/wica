// Makes the installers of the application for the system it runs on, in `packaging/binaries` (ADR
// 0044, 0091): `bun packaging/desktop/package.ts`. The application is built first, in
// `apps/desktop/dist`.

import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { build, type Configuration } from 'electron-builder'

const DESCRIPTION = 'Your Wicamarades, on this computer or on a Wica elsewhere'
const repository = join(import.meta.dir, '../..')
const desktop = join(repository, 'apps/desktop')
const cache = process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache')
const work = join(cache, 'wica-build', 'desktop')
const { version, license } = (await Bun.file(join(repository, 'package.json')).json()) as {
  version: string
  license: string
}
const electron = createRequire(join(desktop, 'package.json')).resolve('electron/package.json')
const { version: electronVersion } = (await Bun.file(electron).json()) as { version: string }

// Everything the application runs is in `dist`, so it goes in alone, without any package.
const staged = join(work, 'application')
await rm(work, { recursive: true, force: true })
await mkdir(staged, { recursive: true })
await cp(join(desktop, 'dist'), join(staged, 'dist'), { recursive: true })
await cp(join(repository, 'LICENSE'), join(staged, 'LICENSE'))
await writeFile(
  join(staged, 'package.json'),
  JSON.stringify({
    name: 'wica',
    productName: 'Wica',
    // The name of its desktop entry, by which Linux finds the icon of its windows.
    desktopName: 'wica.desktop',
    description: DESCRIPTION,
    homepage: 'https://wica.app',
    version,
    license,
    type: 'module',
    main: 'dist/main/main.js',
  }),
)

const config: Configuration = {
  appId: 'app.wica.desktop',
  productName: 'Wica',
  copyright: 'Workers Intelligence Commons',
  electronVersion,
  // On a system of the same kind, the Electron that is installed already: nothing else is fetched.
  electronDist: join(dirname(electron), 'dist'),
  directories: { app: staged, output: join(work, 'made') },
  files: ['**/*'],
  // Its engine and the programs beside it are started from files.
  asar: false,
  npmRebuild: false,
  publish: null,
  protocols: { name: 'Wica', schemes: ['wica'] },
  // The earlier way of making an AppImage turns off the sandbox of its pages.
  toolsets: { appimage: '1.0.3' },
  linux: {
    executableName: 'wica',
    icon: join(desktop, 'assets/icon.png'),
    category: 'Network',
    maintainer: 'Workers Intelligence Commons <https://wica.app>',
    target: ['AppImage', 'pacman'],
    artifactName: 'wica-desktop-${version}-linux-${arch}.${ext}',
  },
  pacman: {
    depends: ['gtk3', 'nss', 'alsa-lib', 'libcups', 'libnotify', 'libsecret'],
    // On one line, which is what pacman reads.
    fpm: ['--description', DESCRIPTION],
  },
  mac: {
    icon: join(desktop, 'assets/icon.png'),
    category: 'public.app-category.productivity',
    target: ['dmg'],
    artifactName: 'wica-desktop-${version}-mac-${arch}.${ext}',
    hardenedRuntime: true,
    entitlements: join(import.meta.dir, 'mac.entitlements'),
    entitlementsInherit: join(import.meta.dir, 'mac.entitlements'),
    extendInfo: {
      NSMicrophoneUsageDescription: 'Wica listens while you dictate a message.',
    },
  },
  win: {
    icon: join(desktop, 'assets/icon.png'),
    target: ['nsis'],
    artifactName: 'wica-desktop-${version}-windows-${arch}.${ext}',
  },
  // For the person alone, without asking for an administrator.
  nsis: { oneClick: true, perMachine: false },
}

const made = await build({ config, projectDir: staged })
const binaries = join(repository, 'packaging/binaries')
await mkdir(binaries, { recursive: true })
for (const file of made.filter((it) => /\.(AppImage|pacman|dmg|exe)$/u.test(it))) {
  const to = join(binaries, basename(file))
  await cp(file, to)
  console.log(to)
}
