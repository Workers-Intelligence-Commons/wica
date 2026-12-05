import { expect, test } from 'bun:test'
import config from '../app.json'

// The mobile builds come later: the interface is built for the web only.
test('Expo builds the interface for the web only', () => {
  expect(config.expo.platforms).toEqual(['web'])
})
