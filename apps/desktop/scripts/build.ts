// Builds the application in `dist/`: the program, the engine, what its pages receive, its own pages,
// and beside them what a Wica on this computer needs, which are its migrations and the interface.

import { cp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { computerDriver } from './computer-driver.ts'

const root = join(import.meta.dir, '..')
const repository = join(root, '../..')
const dist = join(root, 'dist')
const { version } = (await Bun.file(join(repository, 'package.json')).json()) as { version: string }
const define = { WICA_VERSION: JSON.stringify(version) }

await rm(dist, { recursive: true, force: true })
await mkdir(dist, { recursive: true })

async function build(options: Parameters<typeof Bun.build>[0]) {
  const built = await Bun.build({ minify: false, sourcemap: 'none', define, ...options })
  if (!built.success) throw new AggregateError(built.logs, 'The build failed')
}

await build({
  entrypoints: [join(root, 'src/main/main.ts')],
  target: 'node',
  format: 'esm',
  external: ['electron'],
  outdir: join(dist, 'main'),
})
await build({
  entrypoints: [join(root, 'src/engine/main.ts'), join(root, 'src/engine/script-process.ts')],
  target: 'node',
  format: 'esm',
  splitting: true,
  outdir: join(dist, 'engine'),
})
await build({
  entrypoints: [join(root, 'src/command/main.ts')],
  target: 'node',
  format: 'esm',
  outdir: join(dist, 'command'),
})
await build({
  entrypoints: [join(root, 'src/preload/app.ts'), join(root, 'src/preload/wica.ts')],
  target: 'node',
  format: 'cjs',
  external: ['electron'],
  naming: '[name].cjs',
  outdir: join(dist, 'preload'),
})
/** One React for the pages and the design system, which has another of its own to be tested with. */
const oneReact: Bun.BunPlugin = {
  name: 'one-react',
  setup(builder) {
    builder.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path }) => ({
      path: Bun.resolveSync(path, root),
    }))
  },
}
await build({
  entrypoints: [join(root, 'src/pages/index.html')],
  plugins: [oneReact],
  target: 'browser',
  minify: true,
  define: { ...define, 'process.env.NODE_ENV': '"production"' },
  outdir: join(dist, 'pages'),
})
await cp(join(root, 'assets'), join(dist, 'assets'), { recursive: true })
await cp(join(repository, 'packages/core/migrations/sqlite'), join(dist, 'migrations'), {
  recursive: true,
})
const web = join(repository, 'apps/web/dist')
if (!(await Bun.file(join(web, 'index.html')).exists())) {
  console.error('The interface is not built. Build it with: bun run --cwd apps/web build')
  process.exit(1)
}
await cp(web, join(dist, 'web'), { recursive: true })
await computerDriver(
  process.env['WICA_BUILD_FOR'] ?? `${process.platform}-${process.arch}`,
  join(dist, 'computer'),
)
