import { defineConfig } from 'drizzle-kit'
import { schemaFiles } from './schema-files.ts'

export default defineConfig({
  dialect: 'sqlite',
  schema: schemaFiles.sqlite,
  out: './migrations/sqlite',
})
