// What stands in for a piece of the page that failed to draw, so that its failure never takes the
// whole page away. React asks for a class here: nothing else can catch a failure of drawing.

import { Component, type ReactNode } from 'react'

export class Caught extends Component<
  { readonly instead: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    return this.state.failed ? this.props.instead : this.props.children
  }
}
