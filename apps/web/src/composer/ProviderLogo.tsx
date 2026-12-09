// The mark of a provider of models beside its name: its logo from LobeHub's icons, printed in the
// ink of the text through a mask so it follows the light or dark theme, or its initial for a
// provider the set does not draw. The build copies the icons to `/logos/` (scripts/copy-logos.ts).

import type { ModelProviderView } from '@workers-intelligence-commons/wica-client'
import { StyleSheet, View, type ViewStyle } from 'react-native'
import { color, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { basePath } from '../navigation.ts'

const SIZE = 16

/** The CSS mask React Native for Web passes to the page, which React Native's types do not name. */
const masked = (url: string) =>
  ({
    maskImage: `url("${url}")`,
    WebkitMaskImage: `url("${url}")`,
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskPosition: 'center',
    WebkitMaskPosition: 'center',
  }) as unknown as ViewStyle

export function ProviderLogo(props: { readonly provider: ModelProviderView }) {
  const { logo, name } = props.provider
  if (logo === null)
    return (
      <View style={styles.initial} aria-hidden>
        <WebText style={[text.cue, styles.letter]}>{name.charAt(0).toUpperCase()}</WebText>
      </View>
    )
  return (
    <View
      aria-hidden
      style={[styles.logo, masked(`${basePath()}/logos/${encodeURIComponent(logo)}.svg`)]}
    />
  )
}

const styles = StyleSheet.create({
  logo: { width: SIZE, height: SIZE, backgroundColor: color.ink },
  initial: {
    width: SIZE,
    height: SIZE,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { fontSize: 10, lineHeight: 12 },
})
