import { defineConfig } from 'drizzle-kit'
import { schemaFiles } from './schema-files.ts'

export default defineConfig({
  dialect: 'postgresql',
  schema: schemaFiles.postgres,
  out: './migrations/postgres',
})
