// The root of the interface's pages (ADR 0041): Expo Router matches the address against the files
// of this folder, and this layout reads the page it matched as a `Route`, which the frame and the
// page share, then draws the frame of `App.tsx` around the page. The links and moves of the
// interface go through Expo Router's own.

import { router, Slot, useGlobalSearchParams, usePathname, useSegments } from 'expo-router'
import { useMemo } from 'react'
import { App } from '../App.tsx'
import { moveWith, PathContext, RouteContext, routeOf } from '../navigation.ts'

moveWith((path, replace) => (replace ? router.replace(path) : router.push(path)))

export default function Layout() {
  const segments = useSegments()
  const params = useGlobalSearchParams()
  const path = usePathname()
  const key = JSON.stringify([segments, params])
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `key` holds both, by value.
  const route = useMemo(() => routeOf(segments, params), [key])
  return (
    <RouteContext value={route}>
      <PathContext value={path}>
        <App page={<Slot />} />
      </PathContext>
    </RouteContext>
  )
}
