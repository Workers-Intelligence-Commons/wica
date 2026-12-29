// Gives the components of the design system their words in the language shown (ADR 0098).

import { ComponentWordsContext } from '@workers-intelligence-commons/components'
import { type ReactNode, useMemo } from 'react'
import { useWords } from './i18n.ts'

export function ComponentWords(props: { readonly children: ReactNode }) {
  const t = useWords()
  const words = useMemo(
    () => ({
      close: t('common:componentClose'),
      message: t('common:componentMessage'),
      composerHint: t('common:componentComposerHint'),
      send: t('common:componentSend'),
      cancel: t('common:componentCancel'),
      stop: t('common:componentStop'),
      versions: t('common:componentVersions'),
      previousVersion: t('common:componentPreviousVersion'),
      nextVersion: t('common:componentNextVersion'),
      choose: t('common:componentChoose'),
      filter: t('common:componentFilter'),
      filterInGroups: t('common:componentFilterInGroups'),
      other: t('common:componentOther'),
      nothingMatches: t('common:componentNothingMatches'),
    }),
    [t],
  )
  return <ComponentWordsContext value={words}>{props.children}</ComponentWordsContext>
}
