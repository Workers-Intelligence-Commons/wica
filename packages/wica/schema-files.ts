// Each module keeps its Drizzle tables in these files. Migrations and the schema parity test both
// read them from here.
export const schemaFiles = {
  postgres: './src/*/adapters/postgres/schema.ts',
  sqlite: './src/*/adapters/sqlite/schema.ts',
} as const
