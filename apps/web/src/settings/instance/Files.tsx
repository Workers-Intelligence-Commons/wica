// Where the files are kept (ADR 0072, 0080): where Wica runs, or in a bucket of an S3 service. A
// change copies every file first, so the section says how far it is and lets it be given up. No
// folder is ever typed here.

import type {
  FilesPlaceView,
  InstanceSettingsView,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  SecretField,
  Sheet,
  Status,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../../language/i18n.ts'
import { useNotice } from '../../notices.tsx'
import { Failure, Heading, Help, P, Row, Stack } from '../../ui/kit.tsx'
import { useFocusBack, useFocusWhenOpen } from '../../ui/focus.ts'
import { space } from '../../ui/theme.ts'
import { WebView } from '../../ui/web.ts'
import { Confirm, Description, useChanges, useConfirm } from '../frame.tsx'
import {
  clean,
  type InstanceSection,
  Problem,
  saidBy,
  Saved,
  secretHint,
  SettingForm,
  useCheck,
} from './frame.tsx'
import { NumberSetting } from './Limits.tsx'

/** How often the section reads again how far a change is. */
const FOLLOWED_MS = 2_000

type Next = NonNullable<InstanceSettingsView['files']['next']>
type Leaving = NonNullable<InstanceSettingsView['files']['leaving']>
type Bucket = Extract<FilesPlaceView, { kind: 's3' }>

/** The end of the key of a sentence that names a place: each place has a sentence of its own. */
// no translation: the end of a key.
const at = (place: FilesPlaceView) => (place.kind === 'here' ? 'Here' : 'Bucket')
/** The value of the sentences that name a bucket; the others leave it out. */
const bucketOf = (place: FilesPlaceView) => (place.kind === 'here' ? '' : place.bucket)

export function Files({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const { use, next, leaving, gaveUp, only, left } = settings.files
  const [setting, setSetting] = useState(false)
  /** The change was asked for on this page, whose form or window held the focus. */
  const [asked, setAsked] = useState(false)
  const button = useFocusBack(setting)
  const check = useCheck('files', true, JSON.stringify(use))
  const back = useConfirm(
    () => client.keepFilesHere(),
    async () => {
      setAsked(true)
      await reload()
    },
    undefined,
    saidBy,
  )
  const [gone, setGone] = useState(false)
  const away = useConfirm(
    (lost: number) => client.giveUpFilesService(lost),
    async () => {
      setGone(true)
      await reload()
    },
    undefined,
    saidBy,
  )
  // The button that asked went with the problem, so the focus goes to what is next to it.
  const closed = gone && !away.props.open
  useEffect(() => {
    if (!closed) return
    button.current?.focus()
    setGone(false)
  }, [closed, button])
  const moving = next !== null || leaving !== null
  // Its key can be given again at any moment, since a change of place needs it too.
  const unread = use.kind === 's3' && !use.key
  useEffect(() => {
    if (!moving) return
    const timer = setInterval(() => void reload(), FOLLOWED_MS)
    return () => clearInterval(timer)
  }, [moving, reload])
  // The end of a change is told, since the person may have gone on reading meanwhile.
  const was = useRef(use)
  useEffect(() => {
    if (JSON.stringify(was.current) !== JSON.stringify(use))
      notice({ text: say(`instance:kept${at(use)}`, { bucket: bucketOf(use) }) })
    was.current = use
  }, [use, notice])
  return (
    <Stack>
      {setting ? null : check.server !== null ? (
        <Problem check={check} meanwhile={t('instance:filesOtherServer')} />
      ) : (
        <Problem
          check={check}
          meanwhile={t(`instance:filesMeanwhile${at(use)}`)}
          onChange={moving && !unread ? undefined : () => setSetting(true)}
        >
          {use.kind === 'here' ? null : (
            <Button
              variant="quiet"
              onClick={() => away.ask(only)}
              label={t('instance:leaveForGood')}
            />
          )}
        </Problem>
      )}
      {gaveUp === null || moving ? null : (
        <Sheet tone="red" title={t('instance:notMoved')}>
          <P>{gaveUp}</P>
        </Sheet>
      )}
      {moving ? (
        // Nothing behind the window takes the focus before it closes.
        <Moving settings={settings} reload={reload} focused={asked && !back.props.open} />
      ) : null}
      <Description>{t('instance:filesAbout')}</Description>
      <Saved
        title={t(`instance:place${at(use)}`, { bucket: bucketOf(use) })}
        about={
          use.kind === 'here'
            ? t('instance:nothingToSet')
            : t('instance:atRegion', { address: use.endpoint, region: use.region })
        }
      >
        {moving || setting ? null : (
          <>
            <Button
              ref={button}
              variant="quiet"
              onClick={() => setSetting(true)}
              label={use.kind === 'here' ? t('instance:useS3') : t('instance:change')}
            />
            {use.kind === 'here' ? null : (
              <Button
                variant="quiet"
                onClick={() => back.ask(undefined)}
                label={t('instance:keepHereAgain')}
              />
            )}
          </>
        )}
      </Saved>
      {left.map(({ place, files: count }) =>
        count === 0 ? null : (
          <Help key={JSON.stringify(place)}>
            {t('instance:lostWith', { count, bucket: bucketOf(place) })}
          </Help>
        ),
      )}
      {setting && (!moving || unread) ? (
        <BucketForm
          now={use.kind === 's3' ? use : null}
          onDone={async () => {
            await reload()
            setAsked(true)
            setSetting(false)
          }}
          onCancel={() => setSetting(false)}
        />
      ) : null}
      <Heading level={3}>{t('instance:largestFile')}</Heading>
      <FileSize settings={settings} reload={reload} />
      <Heading level={3}>{t('instance:personFilesTitle')}</Heading>
      <PersonFiles settings={settings} reload={reload} />
      <Confirm
        {...away.props}
        title={t('instance:leaveService')}
        action={
          away.asked === 0
            ? t('instance:leaveIt')
            : t('instance:loseFiles', { count: away.asked ?? 0 })
        }
        question={[
          t('instance:waitInstead', { bucket: bucketOf(use) }),
          away.asked === 0
            ? t('instance:noneOnlyThere')
            : t('instance:onlyThere', { count: away.asked ?? 0 }),
          next === null
            ? t('instance:newFilesHere')
            : t(`instance:newFiles${at(next.place)}`, { bucket: bucketOf(next.place) }),
        ].join(' ')}
      />
      <Confirm
        {...back.props}
        title={t('instance:keepHere')}
        action={t('instance:copyBack')}
        question={t('instance:copyBackAsk', { bucket: bucketOf(use) })}
      />
    </Stack>
  )
}

/** The largest file kept, which a Wica of one person sets among its limits. */
export function FileSize({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  return (
    <NumberSetting
      label={t('instance:fileSize')}
      hint={t('instance:fileSizeHint')}
      min={1}
      max={4000}
      value={settings.limits.fileMaxMb}
      save={(fileMaxMb) => client.setServerLimits({ fileMaxMb })}
      reload={reload}
    />
  )
}

/** What the files of one person may take together (ADR 0110), which nothing limits while it is empty. */
export function PersonFiles({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  return (
    <NumberSetting
      optional
      label={t('instance:personFiles')}
      hint={t('instance:personFilesHint')}
      min={1}
      max={1_000_000_000}
      value={settings.limits.personFilesMb}
      save={(personFilesMb) => client.setServerLimits({ personFilesMb })}
      reload={reload}
    />
  )
}

/**
 * What a change of place says while it goes on, and what the person can do about it. The status is a
 * line that never wraps, so it names no place.
 */
type Told = {
  readonly status: string
  readonly about: string
  /** Something waits for the person. */
  readonly waits: boolean
}

/** How far the copy is, or what keeps it from ending. */
function copying(settings: InstanceSettingsView, next: Next): Told {
  const { problem, missing, without, use } = settings.files
  const { copied, total, place } = next
  const status =
    copied + missing >= total
      ? say('instance:checkingFiles')
      : say('instance:copied', { copied, count: total })
  if (problem !== null)
    return { status, waits: true, about: `${problem} ${say('instance:triesAgain')}` }
  if (missing > 0 && without)
    return {
      status,
      waits: false,
      about: say('instance:movesWithout', { count: missing }),
    }
  if (missing > 0)
    return {
      status: say('instance:notFound', { count: missing }),
      waits: true,
      about: say(`instance:looked${at(use)}`, { count: missing, bucket: bucketOf(use) }),
    }
  return {
    status,
    waits: false,
    about: say(`instance:copying${at(place)}`, { bucket: bucketOf(place) }),
  }
}

/** What is still in the place the files left, and why it stays there. */
function emptying(settings: InstanceSettingsView, leaving: Leaving): Told {
  const { problem, use } = settings.files
  const { place, alone, arriving } = leaving
  const status = say('instance:emptying')
  if (alone > 0) {
    const brings = say(`instance:brings${at(place)}`, { count: alone, bucket: bucketOf(place) })
    return {
      status: say('instance:stillToFind', { count: alone }),
      waits: true,
      about: problem === null ? brings : `${problem} ${brings}`,
    }
  }
  if (problem !== null)
    return {
      status,
      waits: true,
      about: [
        problem,
        say(`instance:safe${at(use)}`, { bucket: bucketOf(use) }),
        say(`instance:ifGone${at(place)}`, { bucket: bucketOf(place) }),
      ].join(' '),
    }
  return {
    status,
    waits: false,
    about:
      arriving > 0
        ? say('instance:arriving', { count: arriving })
        : say(`instance:removing${at(place)}`, { bucket: bucketOf(place) }),
  }
}

/** A change of place under way: how far it is, why it waits, and the ways out of it. */
function Moving({ settings, reload, focused }: InstanceSection & { readonly focused: boolean }) {
  const t = useWords()
  // The sheet itself, and not its button, which a key held on Save would press.
  const sheet = useFocusWhenOpen<HTMLElement>(focused)
  const client = useWicaClient()
  const changes = useChanges(reload)
  const { next, leaving, missing, without } = settings.files
  const going = useConfirm(
    (count: number) => client.changePlaceWithout(count),
    reload,
    undefined,
    saidBy,
  )
  const forgetting = useConfirm(
    (count: number) => client.leaveFilesService(count),
    reload,
    undefined,
    saidBy,
  )
  const told =
    next !== null ? copying(settings, next) : leaving !== null ? emptying(settings, leaving) : null
  if (told === null) return null
  const { status, about, waits } = told
  const left = leaving !== null && (waits || leaving.arriving > 0) ? leaving : null
  return (
    <WebView ref={sheet} tabIndex={-1} style={styles.focusable}>
      <Sheet
        tone={waits ? 'red' : 'ochre'}
        title={waits ? t('instance:waiting') : t('instance:movingFiles')}
      >
        <View style={styles.sheet}>
          <Row>
            <Status kind={waits ? 'waiting' : 'running'}>{status}</Status>
          </Row>
          <P>{about}</P>
          <Failure>{changes.failure}</Failure>
          {next === null ? null : (
            <Row gap={space[2]}>
              <Button
                variant="quiet"
                busy={changes.busy}
                onClick={() => void changes.run(() => client.stopMovingFiles(), saidBy)}
                label={t('instance:stopMoving')}
              />
              {missing > 0 && !without ? (
                <Button
                  variant="quiet"
                  onClick={() => going.ask(missing)}
                  label={t('instance:goOnWithout', { count: missing })}
                />
              ) : null}
            </Row>
          )}
          {left === null ? null : (
            <Row>
              <Button
                variant="quiet"
                onClick={() => forgetting.ask(left.alone)}
                label={t('instance:forgetPlace')}
              />
            </Row>
          )}
        </View>
      </Sheet>
      <Confirm
        {...going.props}
        title={t('instance:goOnTitle')}
        action={t('instance:goOn')}
        question={t('instance:goOnAsk', { count: missing })}
      />
      <Confirm
        {...forgetting.props}
        title={t('instance:forgetPlace')}
        action={t('instance:forgetIt')}
        question={forgotten(forgetting.asked ?? 0, leaving)}
      />
    </WebView>
  )
}

/** What is lost with a place that is forgotten. */
function forgotten(alone: number, leaving: Leaving | null): string {
  const arriving = leaving?.arriving ?? 0
  return [
    say('instance:forgetAsk'),
    alone > 0 ? say('instance:forgetLoses', { count: alone }) : '',
    arriving > 0 ? say('instance:forgetArriving', { count: arriving }) : '',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ')
}

function BucketForm(props: {
  readonly now: Bucket | null
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const { now } = props
  const [endpoint, setEndpoint] = useState(now?.endpoint ?? '')
  const [bucket, setBucket] = useState(now?.bucket ?? '')
  const [region, setRegion] = useState(now?.region ?? '')
  const [accessKeyId, setAccessKeyId] = useState(now?.accessKeyId ?? '')
  const [secretAccessKey, setSecretAccessKey] = useState('')
  const same = now !== null && now.endpoint === clean(endpoint) && now.bucket === clean(bucket)
  const account = same && now.accessKeyId === clean(accessKeyId)
  const kept = account && now.key
  const missing = () => {
    if (clean(endpoint) === '') return t('instance:giveServiceAddress')
    if (clean(bucket) === '') return t('instance:giveBucket')
    if (clean(accessKeyId) === '') return t('instance:giveAccessKeyId')
    return clean(secretAccessKey) === '' && !kept ? t('instance:giveSecretKey') : null
  }
  return (
    <SettingForm
      label={t('instance:bucketForm')}
      action={same ? t('instance:save') : t('instance:copyThere')}
      saved={same ? t('instance:newKeyUsed') : t('instance:bucketWorks')}
      wrong={missing}
      save={() =>
        client.setFilesService({
          endpoint: clean(endpoint),
          bucket: clean(bucket),
          region: clean(region) || 'auto',
          accessKeyId: clean(accessKeyId),
          ...(clean(secretAccessKey) === '' ? {} : { secretAccessKey: clean(secretAccessKey) }),
        })
      }
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <TextInput
        label={t('instance:endpoint')}
        type="url"
        hint={t('instance:endpointHint')}
        value={endpoint}
        onChange={(e) => setEndpoint(e.target.value)}
      />
      <TextInput
        label={t('instance:bucket')}
        value={bucket}
        onChange={(e) => setBucket(e.target.value)}
      />
      <TextInput
        label={t('instance:region')}
        hint={t('instance:regionHint')}
        value={region}
        onChange={(e) => setRegion(e.target.value)}
      />
      <TextInput
        label={t('instance:accessKeyId')}
        autoComplete="off"
        value={accessKeyId}
        onChange={(e) => setAccessKeyId(e.target.value)}
      />
      <SecretField
        label={t('instance:secretKey')}
        hint={secretHint(kept, account && !now.key)}
        value={secretAccessKey}
        onChange={(e) => setSecretAccessKey(e.target.value)}
      />
      {same ? null : <Help>{t('instance:bucketTried')}</Help>}
    </SettingForm>
  )
}

const styles = StyleSheet.create({
  sheet: { gap: space[3] },
  focusable: { outlineWidth: 0 },
})
