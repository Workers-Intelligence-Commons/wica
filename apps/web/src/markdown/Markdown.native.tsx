// A reply on iOS and Android, where Streamdown, which draws elements of a web page, cannot run:
// its Markdown shows as written, in the reading type. Metro takes this file instead of
// `Markdown.tsx` on those platforms.

import { Text } from 'react-native'
import { text } from '../ui/theme.ts'

/** A reply in Markdown, shown as its text; `streaming` while its text still grows. */
export function Markdown(props: { readonly text: string; readonly streaming?: boolean }) {
  return <Text style={text.body}>{props.text}</Text>
}

/** The text shows plainly here, so nothing has to load before a reply does. */
export const ReadyMarkdown = () => null
