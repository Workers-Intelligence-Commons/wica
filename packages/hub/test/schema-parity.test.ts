import { describe, expect, test } from 'bun:test'
import { boolean, integer as pgInteger, pgTable, text as pgText } from 'drizzle-orm/pg-core'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { schemaFiles } from '../schema-files.ts'
import { loadTables, schemaDifferences } from './schema-parity.ts'

test('the Postgres and SQLite schemas of the hub define the same tables and columns', async () => {
  const { postgres, sqlite } = await loadTables([schemaFiles.postgres, schemaFiles.sqlite])
  expect(postgres.length).toBeGreaterThan(0)
  expect(schemaDifferences(postgres, sqlite)).toEqual([])
})

describe('schemaDifferences', () => {
  test('reports a table that exists on one side only', () => {
    const pg = pgTable('only_pg', { id: pgText('id').primaryKey() })
    const lite = sqliteTable('only_sqlite', { id: text('id').primaryKey() })
    expect(schemaDifferences([pg], [lite])).toEqual([
      { kind: 'table-on-one-side', table: 'only_pg', side: 'postgres' },
      { kind: 'table-on-one-side', table: 'only_sqlite', side: 'sqlite' },
    ])
  })

  test('reports a column that exists on one side only', () => {
    const pg = pgTable('t', { id: pgText('id').primaryKey(), extra: pgText('extra') })
    const lite = sqliteTable('t', { id: text('id').primaryKey() })
    expect(schemaDifferences([pg], [lite])).toEqual([
      { kind: 'column-on-one-side', table: 't', column: 'extra', side: 'postgres' },
    ])
  })

  test('reports columns whose types or nullability differ', () => {
    const pg = pgTable('t', { flag: boolean('flag').notNull(), size: pgInteger('size') })
    const lite = sqliteTable('t', { flag: text('flag').notNull(), size: integer('size').notNull() })
    expect(schemaDifferences([pg], [lite])).toEqual([
      {
        kind: 'column-mismatch',
        table: 't',
        column: 'flag',
        postgres: { dataType: 'boolean', notNull: true, primary: false },
        sqlite: { dataType: 'string', notNull: true, primary: false },
      },
      {
        kind: 'column-mismatch',
        table: 't',
        column: 'size',
        postgres: { dataType: 'number', notNull: false, primary: false },
        sqlite: { dataType: 'number', notNull: true, primary: false },
      },
    ])
  })

  test('accepts the same column written with each dialect’s types', () => {
    const pg = pgTable('t', { flag: boolean('flag').notNull() })
    const lite = sqliteTable('t', { flag: integer('flag', { mode: 'boolean' }).notNull() })
    expect(schemaDifferences([pg], [lite])).toEqual([])
  })
})
