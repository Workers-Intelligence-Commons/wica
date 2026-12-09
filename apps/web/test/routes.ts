// Reads an address as the interface does: Expo Router matches it against the files of `src/app`,
// as the built interface does, and `routeOf` reads the page it matched.

import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { findFocusedRoute } from 'expo-router/build/fork/findFocusedRoute'
import { getLinkingConfig } from 'expo-router/build/getLinkingConfig'
import { getRoutes } from 'expo-router/build/getRoutes'
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs'
import { type Route, type RouteParams, routeOf } from '../src/navigation.ts'

const app = fileURLToPath(new URL('../src/app/', import.meta.url))

/** The files of `src/app`, by their path without the extension, as Expo Router names them. */
export const routeFiles: readonly string[] = readdirSync(app, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => file.replace(/\.tsx$/u, ''))
  .toSorted()

const page = () => null
const context = inMemoryContext(Object.fromEntries(routeFiles.map((file) => [file, page])))
const routes = getRoutes(context, { internal_stripLoadRoute: true, platform: 'web' } as never)
if (routes === null) throw new Error('Expo Router found no route in src/app')
const linking = getLinkingConfig(routes, context, { metaOnly: false } as never)

/** The file `path` matches, and the parameters of the address, as Expo Router reads them. */
export function match(path: string): { readonly file: string; readonly params: RouteParams } {
  const state = linking.getStateFromPath?.(path, linking.config as never)
  const focused = findFocusedRoute(state as never) as
    | { name: string; params?: Record<string, string | string[]> }
    | undefined
  if (focused === undefined) throw new Error(`Expo Router matches no route for ${path}`)
  return { file: focused.name, params: focused.params ?? {} }
}

/** The page `path` names, as the root layout reads it. */
export function read(path: string): Route {
  const { file, params } = match(path)
  // `useSegments` gives a file's segments without a last `index`.
  const segments = file.split('/')
  if (segments.at(-1) === 'index') segments.pop()
  return routeOf(segments, params)
}
