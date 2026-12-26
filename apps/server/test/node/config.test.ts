import { expect, test } from 'bun:test'
import postgres from 'postgres'
import { readConfig } from '../../src/node/config.ts'

const env = {
  DATABASE_URL: 'postgres://wica@127.0.0.1:1/wica',
  WICA_URL: 'https://wica.example.org',
  WICA_MODEL_URL: 'https://serving.example.org/v1',
  WICA_MODEL: 'some-model',
  WICA_FILES_FOLDER: '/data/files',
}

test('reads the settings, with their defaults', () => {
  expect(readConfig(env)).toEqual({
    databaseUrl: env.DATABASE_URL,
    port: 3000,
    files: { place: { kind: 'folder', folder: '/data/files' }, maxBytes: 100_000_000 },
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

test('names what is missing to keep files, and takes a folder or a bucket (ADR 0072)', () => {
  const { WICA_FILES_FOLDER: _, ...without } = env
  const s3 = {
    WICA_S3_ENDPOINT: 'https://{bucket}.objects.example',
    WICA_S3_BUCKET: 'wica-files',
    WICA_S3_REGION: 'auto',
    WICA_S3_ACCESS_KEY_ID: 'id',
    WICA_S3_SECRET_ACCESS_KEY: 'secret',
  }
  expect(() => readConfig(without)).toThrow(/set WICA_FILES_FOLDER .* or WICA_S3_ENDPOINT/u)
  expect(readConfig({ ...without, ...s3, WICA_FILES_FOLDER: '' }).files.place).toEqual({
    kind: 's3',
    endpoint: 'https://{bucket}.objects.example',
    bucket: 'wica-files',
    region: 'auto',
    accessKeyId: 'id',
    secretAccessKey: 'secret',
  })
  expect(() => readConfig({ ...without, ...s3, WICA_S3_REGION: '' })).toThrow('WICA_S3_REGION')
  expect(() => readConfig({ ...env, ...s3 })).toThrow('not both')
  expect(() => readConfig({ ...env, WICA_FILES_FOLDER: 'files' })).toThrow('full path')
  expect(readConfig({ ...env, WICA_FILE_MAX_MB: '25' }).files.maxBytes).toBe(25_000_000)
  for (const wrong of ['0', '4001', 'a lot'])
    expect(() => readConfig({ ...env, WICA_FILE_MAX_MB: wrong })).toThrow('WICA_FILE_MAX_MB')
})
