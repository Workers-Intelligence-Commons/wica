// Runs in Electron's own Node: SQLite databases that a test drives, one request and one answer at a
// time, over two pipes.

import { closeSync, openSync, readSync, writeSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const input = openSync(process.argv[2], 'r')
const output = openSync(process.argv[3], 'w')
const databases = new Map()
const statements = new Map()
let next = 0

const pack = (value) => {
  if (value instanceof Uint8Array) return { b: Buffer.from(value).toString('base64') }
  if (Array.isArray(value)) return value.map(pack)
  if (value !== null && typeof value === 'object')
    return { o: Object.entries(value).map(([key, it]) => [key, pack(it)]) }
  return typeof value === 'bigint' ? { i: String(value) } : value
}
const unpack = (value) =>
  value !== null && typeof value === 'object' ? Buffer.from(value.b, 'base64') : value

const does = {
  open(path) {
    databases.set(++next, new DatabaseSync(path, { enableForeignKeyConstraints: false }))
    return next
  },
  close: (id) => databases.get(id).close(),
  exec: (id, sql) => databases.get(id).exec(sql),
  prepare(id, sql) {
    statements.set(++next, databases.get(id).prepare(sql))
    return next
  },
  ask(id, how, arrays, params) {
    const statement = statements.get(id)
    statement.setReturnArrays(arrays)
    return statement[how](...params.map(unpack))
  },
}

let held = Buffer.alloc(0)
const chunk = Buffer.alloc(1 << 20)
for (;;) {
  const end = held.indexOf(10)
  if (end === -1) {
    const read = readSync(input, chunk)
    if (read === 0) break
    held = Buffer.concat([held, chunk.subarray(0, read)])
    continue
  }
  const [name, ...args] = JSON.parse(held.subarray(0, end).toString())
  held = held.subarray(end + 1)
  let answer
  try {
    answer = { v: pack(does[name](...args)) }
  } catch (error) {
    answer = { e: error.message, code: error.code, errcode: error.errcode, errstr: error.errstr }
  }
  const line = Buffer.from(`${JSON.stringify(answer)}\n`)
  for (let at = 0; at < line.length;) at += writeSync(output, line, at)
}
closeSync(output)
