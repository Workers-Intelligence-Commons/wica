// The parts of a message other than its words: text a tool returned, images and files.

import type { Part } from '@workers-intelligence-commons/wica-client'
import { Image, StyleSheet } from 'react-native'
import { OutLink } from '../Link.tsx'
import { Ledger, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'

export function Parts({ parts }: { readonly parts: readonly Part[] }) {
  if (parts.length === 0) return null
  const images = parts.filter((p) => p.type === 'file' && p.mediaType.startsWith('image/'))
  return (
    <Stack gap={space[2]}>
      {parts.map((p, i) =>
        p.type === 'text' ? (
          <Ledger key={i}>{p.text}</Ledger>
        ) : p.mediaType.startsWith('image/') && p.uri.startsWith('data:') ? (
          <Image
            key={i}
            source={{ uri: p.uri }}
            style={styles.image}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
            accessibilityLabel={
              images.length === 1
                ? 'An image'
                : `Image ${images.indexOf(p) + 1} of ${images.length}`
            }
          />
        ) : (
          <OutLink key={i} href={p.uri}>
            File {p.mediaType}
          </OutLink>
        ),
      )}
    </Stack>
  )
}

const styles = StyleSheet.create({
  image: { width: 320, height: 240, maxWidth: '100%' },
})
