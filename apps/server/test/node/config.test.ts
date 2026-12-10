import { expect, test } from 'bun:test'
import postgres from 'postgres'
import { readConfig } from '../../src/node/config.ts'

const env = {
  DATABASE_URL: 'postgres://wica@127.0.0.1:1/wica',
  WICA_URL: 'https://wica.example.org',
  WICA_MODEL_URL: 'https://serving.example.org/v1',
  WICA_MODEL: 'some-model',
}

test('reads the settings, with their defaults', () => {
  expect(readConfig(env)).toEqual({
    databaseUrl: env.DATABASE_URL,
    port: 3000,
    publicUrl: env.WICA_URL,
    accountsSecret: null,
    model: { baseUrl: env.WICA_MODEL_URL, model: 'some-model' },
    dailyWakes: 100,
    migrations: '/app/migrations',
    testMode: false,
    settings: env,
  })
  // Only the test harness's exact setting turns the test mode on.
  expect(readConfig({ ...env, WICA_TEST_MODE: '1' }).testMode).toBe(true)
  expect(readConfig({ ...env, WICA_TEST_MODE: 'yes' }).testMode).toBe(false)
})

test('runs with no default model, but not with half of one', () => {
  expect(readConfig({ ...env, WICA_MODEL_URL: '', WICA_MODEL: '' }).model).toBeNull()
  expect(() => readConfig({ ...env, WICA_MODEL: '' })).toThrow('WICA_MODEL is not set')
})

test('names the setting that is missing or malformed', () => {
  expect(() => readConfig({ ...env, PORT: 'eighty' })).toThrow('PORT must be a whole number')
})

test('composes the Wica module without connecting to Postgres before it listens', async () => {
  const { postgresJsNotifications } = await import('../../src/node/wica.ts')
  const sql = postgres(env.DATABASE_URL)
  expect(typeof postgresJsNotifications(sql).notify).toBe('function')
  await sql.end()
})
