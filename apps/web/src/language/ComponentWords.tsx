// Gives the components of the design system their words in the language shown (ADR 0098).

import {
  type ComponentWords as Words,
  ComponentWordsContext,
} from '@workers-intelligence-commons/components'
import { type ReactNode, useMemo } from 'react'
import { useWords } from './i18n.ts'

export function ComponentWords(props: { readonly children: ReactNode }) {
  const t = useWords()
  // Typed whole, so that a word the components gain is missing here until it is given.
  const words = useMemo(
    (): Words => ({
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
      filterOf: (label) => t('common:componentFilterOf', { label }),
      groupsOf: (label) => t('common:componentGroupsOf', { label }),
      messages: t('common:componentMessages'),
      conversations: t('common:componentConversations'),
      loading: t('common:componentLoading'),
      you: t('common:componentYou'),
      assistant: t('common:componentAssistant'),
      messageInterrupted: t('common:componentMessageInterrupted'),
      messageFailed: t('common:componentMessageFailed'),
      statusRunning: t('common:componentStatusRunning'),
      statusWaiting: t('common:componentStatusWaiting'),
      statusOffline: t('common:componentStatusOffline'),
      statusDone: t('common:componentStatusDone'),
      toolRunning: t('common:componentToolRunning'),
      toolAwaitingApproval: t('common:componentToolAwaitingApproval'),
      toolDone: t('common:componentToolDone'),
      toolError: t('common:componentToolError'),
      stepFailed: t('common:componentStepFailed'),
      question: t('common:componentQuestion'),
      notice: t('common:componentNotice'),
      admitted: t('common:componentAdmitted'),
      refused: t('common:componentRefused'),
      pending: t('common:componentPending'),
      license: t('common:componentLicense'),
      credit: t('common:componentCredit'),
      revision: t('common:componentRevision'),
      checksum: t('common:componentChecksum'),
      decision: t('common:componentDecision'),
    }),
    [t],
  )
  return <ComponentWordsContext value={words}>{props.children}</ComponentWordsContext>
}
