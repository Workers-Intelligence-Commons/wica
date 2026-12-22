// Runs the browser test files side by side, each in its own `bun test` process, so that a file
// keeps its own server, its own port (chosen by the system), its own temporary folder and its own
// browser, and no two files can meet. It prints each file's output when the file ends, then the
// total, and exits with 1 when any file failed.
//
//   bun test/browser/run.ts                 # in apps/web: every `*.browser.ts` file
//   WICA_BROWSER_JOBS=4 bun test/browser/run.ts   # at most 4 files at a time (default 6)

import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const folder = import.meta.dir
const jobs = Math.max(1, Number(process.env.WICA_BROWSER_JOBS ?? 6))

/** The files, the biggest first: they are the ones that decide when the run ends. */
const files = readdirSync(folder)
  .filter((name) => name.endsWith('.browser.ts'))
  .map((name) => ({ path: join(folder, name), size: Bun.file(join(folder, name)).size }))
  .toSorted((a, b) => b.size - a.size)
  .map((file) => file.path)

type Outcome = { readonly file: string; readonly code: number; readonly output: string }

async function run(file: string): Promise<Outcome> {
  const child = Bun.spawn(['bun', 'test', file], {
    cwd: join(folder, '../..'),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { file, code, output: out + err }
}

const started = performance.now()
const outcomes: Outcome[] = []
const queue = [...files]
async function worker() {
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    const outcome = await run(file)
    outcomes.push(outcome)
    console.log(`\n=== ${outcome.file.slice(folder.length + 1)} (exit ${outcome.code}) ===`)
    console.log(outcome.output.trimEnd())
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, worker))

const count = (word: 'pass' | 'fail') =>
  outcomes.reduce(
    (sum, { output }) =>
      sum + Number(new RegExp(`^\\s*(\\d+) ${word}$`, 'm').exec(output)?.[1] ?? 0),
    0,
  )
const failed = outcomes.filter(({ code }) => code !== 0)
console.log(
  `\n${count('pass')} pass\n${count('fail')} fail\nRan ${files.length} files. [${((performance.now() - started) / 1000).toFixed(2)}s]`,
)
if (failed.length > 0) {
  console.log(`Failed files: ${failed.map(({ file }) => file.slice(folder.length + 1)).join(', ')}`)
  process.exit(1)
}
