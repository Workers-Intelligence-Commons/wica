import { expect, test } from 'bun:test'
import config from '../app.json'
import { serverAddressSetting } from '../app.config.ts'

// The mobile builds come later: the interface is built for the web only.
test('Expo builds the interface for the web only', () => {
  expect(config.expo.platforms).toEqual(['web'])
})

// The official instance serves the interface from wica.app/space and the server from
// api.wica.app, so the build names the server (ADR 0042); without it, the page's own origin serves
// both, as on every other Wica.
test("WICA_SERVER_URL names the server's origin, and nothing else", () => {
  expect(serverAddressSetting(undefined)).toBe('')
  expect(serverAddressSetting('')).toBe('')
  expect(serverAddressSetting('  https://api.wica.app/  ')).toBe('https://api.wica.app')
  expect(serverAddressSetting('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000')
  for (const wrong of [
    'api.wica.app',
    'https://api.wica.app/v1',
    'https://api.wica.app?x=1',
    'https://api.wica.app#top',
    'ftp://api.wica.app',
  ])
    expect(() => serverAddressSetting(wrong)).toThrow('WICA_SERVER_URL')
})
