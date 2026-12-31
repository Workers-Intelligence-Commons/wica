// What the sections of the group « This Wica Instance » share (ADR 0080): the settings read once
// for all of them, a saved setting tried as its section opens, with what is wrong at the top, and
// the form that sets it.

import type {
  CheckedSetting,
  ClientFailure,
  ClientResult,
  InstanceSettingsView,
  SettingCheckView,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Sheet } from '@workers-intelligence-commons/components'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../../language/i18n.ts'
import { useNotice } from '../../notices.tsx'
import { Failure, Help, P, Row, RowItem, Rows, RowWords, Spacer } from '../../ui/kit.tsx'
import { useFocusFirstField } from '../../ui/focus.ts'
import { space, text } from '../../ui/theme.ts'
import { WebText } from '../../ui/web.ts'
import { Panel, useChanges } from '../frame.tsx'

/** What a section is given: the settings as they are, and how to read them again. */
export type InstanceSection = {
  readonly settings: InstanceSettingsView
  readonly reload: () => Promise<void>
}

/** A field without what a person pastes around it. */
export const clean = (value: string) => value.trim()

/** Wica's own sentence about what is wrong with a setting, where it gives one (ADR 0080). */
export const saidBy = (failure: ClientFailure): string | null =>
  'reason' in failure && typeof failure.reason === 'string' ? failure.reason : null

/** The number a person typed, or `null` for what is none. */
export function numberOf(value: string): number | null {
  const typed = value.trim().replace(',', '.')
  const number = Number(typed)
  return typed === '' || !Number.isFinite(number) ? null : number
}

const WORKS: SettingCheckView = { problem: null, server: null }

/** Tries a saved setting when its section opens, and again on demand. */
export function useCheck(setting: CheckedSetting, saved: boolean, version: string) {
  const client = useWicaClient()
  const [{ problem, server }, setFound] = useState<SettingCheckView>(WORKS)
  const [busy, setBusy] = useState(false)
  const check = useCallback(async () => {
    setBusy(true)
    const answer = await client.checkInstanceSetting(setting)
    setBusy(false)
    if (answer.ok) setFound(answer.value)
  }, [client, setting])
  useEffect(() => {
    setFound(WORKS)
    if (saved) void check()
    // `version` names what is saved: another one is tried again.
  }, [check, saved, version])
  return { problem, server, busy, check }
}

/** What a saved setting says when it stopped working, at the top of its section. */
export function Problem(props: {
  readonly check: ReturnType<typeof useCheck>
  /** What does not work meanwhile, in a sentence. */
  readonly meanwhile: string
  /** Absent where changing the setting is no answer. */
  readonly onChange?: (() => void) | undefined
  /** Another way out, beside the usual ones. */
  readonly children?: ReactNode
}) {
  const t = useWords()
  const { problem, busy, check } = props.check
  if (problem === null) return null
  return (
    <View role="alert">
      <Sheet tone="red" title={t('instance:notWorking')}>
        <View style={styles.sheet}>
          <P>{problem}</P>
          <P>{props.meanwhile}</P>
          <Row gap={space[2]}>
            {props.onChange === undefined ? null : (
              <Button onClick={props.onChange} label={t('instance:changeIt')} />
            )}
            <Button
              variant="quiet"
              busy={busy}
              onClick={() => void check()}
              label={t('common:tryAgain')}
            />
            {props.children}
          </Row>
        </View>
      </Sheet>
    </View>
  )
}

/** What is set, in a line, with what can be done about it. */
export function Saved(props: {
  readonly title: string
  readonly about: string
  readonly children?: ReactNode
}) {
  return (
    <Rows>
      <RowItem>
        <RowWords>
          <WebText style={text.cue}>{props.title}</WebText>
          <Help>{props.about}</Help>
        </RowWords>
        <Spacer />
        <Row gap={space[1]}>{props.children}</Row>
      </RowItem>
    </Rows>
  )
}

/**
 * The form of a setting. Wica tries what is typed before it keeps it, so the button stays at work a
 * few seconds, and what does not work is said under the fields, which keep what was typed.
 */
export function SettingForm(props: {
  readonly label: string
  /** What its button says, « Save » when it is absent. */
  readonly action?: string
  /** What is wrong with the fields before they are sent; `null` when they may be. */
  readonly wrong: () => string | null
  readonly save: () => ClientResult<InstanceSettingsView>
  readonly saved: string
  readonly onDone: () => Promise<void>
  /** Absent where nothing is set yet, and the form is all there is. */
  readonly onCancel?: (() => void) | undefined
  /** What the fields hold: what was wrong with it is said until it changes. */
  readonly typed?: string
  readonly children: ReactNode
}) {
  const t = useWords()
  const changes = useChanges(props.onDone)
  const { setFailure } = changes
  useEffect(() => setFailure(null), [props.typed, setFailure])
  const notice = useNotice()
  // A form a button opened takes the focus; the one a section opens with leaves it.
  const box = useFocusFirstField(props.onCancel !== undefined)
  const save = async () => {
    if (changes.busy) return
    const wrong = props.wrong()
    if (wrong !== null) return changes.setFailure(wrong)
    if ((await changes.run(props.save, saidBy)) !== null) notice({ text: props.saved })
  }
  return (
    <Panel label={props.label} box={box}>
      {props.children}
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button
          variant="primary"
          busy={changes.busy}
          onClick={() => void save()}
          label={props.action ?? t('instance:save')}
        />
        {props.onCancel === undefined ? null : (
          <Button
            variant="quiet"
            disabled={changes.busy}
            onClick={props.onCancel}
            label={t('common:cancel')}
          />
        )}
      </Row>
    </Panel>
  )
}

/** The hint of a field for a secret, which says whether one is kept. */
export const secretHint = (kept: boolean, lost = false) =>
  kept ? say('instance:secretKept') : lost ? say('instance:secretLost') : say('instance:secretNew')

const styles = StyleSheet.create({ sheet: { gap: space[3] } })
