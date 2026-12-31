// Makes every size of letters and of lines in the stylesheets follow the size of the text the person
// chose (`src/ui/letters.ts`), the design system's included.

import { scaled } from './src/ui/letters.ts'

const PIXELS = /^(\d+(?:\.\d+)?)px$/u

export default {
  plugins: [
    {
      postcssPlugin: 'wica-text-size',
      Declaration(declaration) {
        if (declaration.prop !== 'font-size' && declaration.prop !== 'line-height') return
        const [, px] = PIXELS.exec(declaration.value) ?? []
        if (px !== undefined) declaration.value = scaled(Number(px))
      },
    },
  ],
}
