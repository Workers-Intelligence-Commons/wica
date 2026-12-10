// The design system's slogan takes its words as one string, which it splits itself. A page of
// Astro hands a component its children as a list, so this passes the words on as that string.

import { Slogan as WicSlogan } from '@workers-intelligence-commons/components'

export function Slogan({ text }: { readonly text: string }) {
  return <WicSlogan tone="ink" children={text} />
}
