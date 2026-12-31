// What Wica shows the person once and never again, such as an API key a Wicamarade asked for (ADR
// 0056): the Wicamarade never reads it. The window stands over every page, because the sheet whose
// answer made it goes away as soon as it is answered.

import { useWords } from '../language/i18n.ts'
import { Button, Dialog } from '@workers-intelligence-commons/components'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { Ledger, P, Row, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'

const OnceContext = createContext<(secret: unknown) => void>(() => {})

/** Shows the secret an answer brought back, when it did. */
export const useShowOnce = () => useContext(OnceContext)

/** The value the person copies: an address is used whole, and a key is its token. */
export function secretText(secret: unknown): string | null {
  if (typeof secret === 'string') return secret
  if (typeof secret !== 'object' || secret === null) return null
  const { url, token } = secret as { url?: unknown; token?: unknown }
  return typeof url === 'string' ? url : typeof token === 'string' ? token : null
}

export function OnceProvider(props: { readonly children: ReactNode }) {
  const t = useWords()

  const [shown, setShown] = useState<string | null>(null)
  return (
    <OnceContext value={(secret) => setShown((now) => secretText(secret) ?? now)}>
      {props.children}
      <Dialog
        open={shown !== null}
        onClose={() => setShown(null)}
        title={t('conversation:copyItNow')}
        closeLabel={t('common:close')}
      >
        <Stack gap={space[4]}>
          <P>{t('conversation:onlyYouSeeThisWicaWill')}</P>
          <Ledger>{shown}</Ledger>
          <Row gap={space[2]}>
            <Button
              onClick={() => void navigator.clipboard?.writeText(shown ?? '')}
              label={t('conversation:copy')}
            />
            <Button
              variant="primary"
              onClick={() => setShown(null)}
              label={t('conversation:iCopiedIt')}
            />
          </Row>
        </Stack>
      </Dialog>
    </OnceContext>
  )
}
