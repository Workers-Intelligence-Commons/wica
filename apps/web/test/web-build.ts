// What a test needs to draw the interface as the web build does: React Native for Web stands in for
// React Native, as Expo's web export does, and the design system's components use the app's React.
// Bun keeps one module registry for every test file of a run, so each file that draws the
// interface registers this before it imports any of it, whichever file runs first.

import { plugin } from 'bun'
import { dirname } from 'node:path'

/** The React the design system's components find, and the app's, which they draw with in the build. */
const components = dirname(
  Bun.resolveSync('@workers-intelligence-commons/components', import.meta.dir),
)
const theirReact = dirname(Bun.resolveSync('react', components))
const ourReact = dirname(Bun.resolveSync('react', import.meta.dir))

plugin({
  name: 'react-native for the web',
  setup(build) {
    const web = Bun.resolveSync('react-native-web', import.meta.dir)
    build.onLoad({ filter: /\/node_modules\/react-native\/index\.js$/u }, () => ({
      contents: `export * from ${JSON.stringify(web)}`,
      loader: 'js',
    }))
    // React is a peer of the design system's components, so they use the app's React, and not the
    // copy the design system installs for its own tests, whose hooks would find no renderer.
    if (theirReact === ourReact) return
    const escaped = theirReact.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&')
    build.onLoad({ filter: new RegExp(`^${escaped}/.*\\.js$`, 'u') }, (args) => ({
      contents: `export * from ${JSON.stringify(ourReact + args.path.slice(theirReact.length))}`,
      loader: 'js',
    }))
  },
})
