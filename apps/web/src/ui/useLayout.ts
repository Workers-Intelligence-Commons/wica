// The layout of the window, kept current as its width changes.

import { useWindowDimensions } from 'react-native'
import { type Layout, layoutOf } from './layout.ts'

/** The layout of the window's width now, kept current as it changes. */
export function useLayout(): Layout {
  return layoutOf(useWindowDimensions().width)
}
