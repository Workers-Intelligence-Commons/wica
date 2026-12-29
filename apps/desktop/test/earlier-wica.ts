// A program that holds a database as `wica start` of an earlier version did, until its standard
// input ends: `bun earlier-wica.ts <database> <migrations>`.

import { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'

const [path = '', migrationsFolder = ''] = process.argv.slice(2)
const sqlite = new Database(path)
sqlite.run('PRAGMA journal_mode = WAL')
migrate(drizzle(sqlite), { migrationsFolder })
sqlite.run('create table kept (word text)')
sqlite.run("insert into kept values ('hello')")
console.log('ready')
await Bun.stdin.text()
sqlite.run("update kept set word = 'hello again'")
