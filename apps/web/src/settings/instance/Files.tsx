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

const nameOf = (place: FilesPlaceView) =>
  place.kind === 'here' ? 'Where this Wica runs' : `The bucket ${place.bucket}`
const inWords = (place: FilesPlaceView) =>
  place.kind === 'here' ? 'where this Wica runs' : `the bucket ${place.bucket}`
const files = (count: number) => (count === 1 ? '1 file' : `${count} files`)

export function Files({ settings, reload }: InstanceSection) {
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
      notice({ text: `Files are now kept ${use.kind === 'here' ? '' : 'in '}${inWords(use)}.` })
    was.current = use
  }, [use, notice])
  return (
    <Stack>
      {setting ? null : check.server !== null ? (
        <Problem
          check={check}
          meanwhile="No file is lost, but whoever reaches Wica through this server reads that their files are not there."
        />
      ) : (
        <Problem
          check={check}
          meanwhile={
            use.kind === 'here'
              ? 'Until then, files cannot be opened or added. None is lost.'
              : 'Until then, files cannot be opened or added. If the service may only be down, wait: every file is there again once it works.'
          }
          onChange={moving && !unread ? undefined : () => setSetting(true)}
        >
          {use.kind === 'here' ? null : (
            <Button variant="quiet" onClick={() => away.ask(only)} label="Leave it for good" />
          )}
        </Problem>
      )}
      {gaveUp === null || moving ? null : (
        <Sheet tone="red" title="Not moved">
          <P>{gaveUp}</P>
        </Sheet>
      )}
      {moving ? (
        // Nothing behind the window takes the focus before it closes.
        <Moving settings={settings} reload={reload} focused={asked && !back.props.open} />
      ) : null}
      <Description>
        The files people and Wicamarades add are kept where this Wica runs, unless you choose an S3
        service, which many hosts offer and which holds more.
      </Description>
      <Saved
        title={nameOf(use)}
        about={
          use.kind === 'here' ? 'Nothing to set.' : `At ${use.endpoint}, region ${use.region}.`
        }
      >
        {moving || setting ? null : (
          <>
            <Button
              ref={button}
              variant="quiet"
              onClick={() => setSetting(true)}
              label={use.kind === 'here' ? 'Use an S3 service' : 'Change'}
            />
            {use.kind === 'here' ? null : (
              <Button
                variant="quiet"
                onClick={() => back.ask(undefined)}
                label="Keep them here again"
              />
            )}
          </>
        )}
      </Saved>
      {left.map(({ place, files: count }) =>
        count === 0 ? null : (
          <Help key={JSON.stringify(place)}>
            {`${files(count)} ${count === 1 ? 'was' : 'were'} lost with ${inWords(place)}, which this Wica left. If that service works again, use it here again: Wica finds ${them(count)}.`}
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
      <Heading level={3}>The largest file</Heading>
      <FileSize settings={settings} reload={reload} />
      <Confirm
        {...away.props}
        title="Leave this service"
        action={away.asked === 0 ? 'Leave it' : `Lose ${files(away.asked ?? 0)}`}
        question={`Wait instead if ${inWords(use)} may only be down. ${
          away.asked === 0
            ? 'No file is only there, so none is lost.'
            : `${files(away.asked ?? 0)} ${away.asked === 1 ? 'is' : 'are'} only there. ${away.asked === 1 ? 'It is' : 'They are'} lost if you leave, and cannot come back unless the service does.`
        } New files are then kept ${next === null ? '' : next.place.kind === 'here' ? '' : 'in '}${next === null ? 'where this Wica runs' : inWords(next.place)}.`}
      />
      <Confirm
        {...back.props}
        title="Keep the files here"
        action="Copy them back"
        question={`Copy every file from ${inWords(use)} back to where this Wica runs, then stop using the bucket? Check first that there is room for them.`}
      />
    </Stack>
  )
}

/** The largest file kept, which a Wica of one person sets among its limits. */
export function FileSize({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  return (
    <NumberSetting
      label="Megabytes for one file"
      hint="A larger one is refused, and the person is told why. At most 4000."
      min={1}
      max={4000}
      value={settings.limits.fileMaxMb}
      save={(fileMaxMb) => client.setServerLimits({ fileMaxMb })}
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

const them = (count: number) => (count === 1 ? 'it' : 'them')
const AGAIN = 'Wica tries again by itself.'

/** How far the copy is, or what keeps it from ending. */
function copying(settings: InstanceSettingsView, next: Next): Told {
  const { problem, missing, without, use } = settings.files
  const { copied, total, place } = next
  const status =
    copied + missing >= total
      ? 'Checking that no file is left behind'
      : `${copied} of ${files(total)} copied`
  if (problem !== null) return { status, waits: true, about: `${problem} ${AGAIN}` }
  if (missing > 0 && without)
    return {
      status,
      waits: false,
      about: `Wica changes place in a moment, without ${files(missing)} that it cannot find.`,
    }
  if (missing > 0)
    return {
      status: `${files(missing)} cannot be found`,
      waits: true,
      about: `Wica looked ${use.kind === 'here' ? '' : 'in '}${inWords(use)} and did not find ${them(missing)}, so it waits. Start the server that has ${them(missing)}, or put ${them(missing)} back: Wica looks again by itself. You can also go on without ${them(missing)}.`,
    }
  return {
    status,
    waits: false,
    about: `Wica copies the files to ${inWords(place)}, and changes place a minute after the last one is there. Every file still opens meanwhile, and you may leave this page.`,
  }
}

/** What is still in the place the files left, and why it stays there. */
function emptying(settings: InstanceSettingsView, leaving: Leaving): Told {
  const { problem, use } = settings.files
  const { place, alone, arriving } = leaving
  const status = 'Emptying the former place'
  if (alone > 0)
    return {
      status: `${files(alone)} still to find`,
      waits: true,
      about: `${problem === null ? '' : `${problem} `}Wica looks for ${them(alone)} ${place.kind === 'here' ? '' : 'in '}${inWords(place)}, the former place, and brings ${them(alone)} as soon as it can. Start the server that has ${them(alone)}, or put ${them(alone)} back.`,
    }
  if (problem !== null)
    return {
      status,
      waits: true,
      about: `${problem} Every file is safe ${use.kind === 'here' ? '' : 'in '}${inWords(use)}. If ${inWords(place)} is gone for good, forget it: the copies in it stay there.`,
    }
  return {
    status,
    waits: false,
    about:
      arriving > 0
        ? `Every file is in its new place. ${files(arriving)} began to arrive in the former one before the change, so Wica waits for ${them(arriving)}, an hour at most.`
        : `Every file is in its new place. Wica removes the copies left ${place.kind === 'here' ? '' : 'in '}${inWords(place)}.`,
  }
}

/** A change of place under way: how far it is, why it waits, and the ways out of it. */
function Moving({ settings, reload, focused }: InstanceSection & { readonly focused: boolean }) {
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
      <Sheet tone={waits ? 'red' : 'ochre'} title={waits ? 'Waiting' : 'Moving files'}>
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
                label="Stop, change nothing"
              />
              {missing > 0 && !without ? (
                <Button
                  variant="quiet"
                  onClick={() => going.ask(missing)}
                  label={`Go on without ${them(missing)}`}
                />
              ) : null}
            </Row>
          )}
          {left === null ? null : (
            <Row>
              <Button
                variant="quiet"
                onClick={() => forgetting.ask(left.alone)}
                label="Forget that place"
              />
            </Row>
          )}
        </View>
      </Sheet>
      <Confirm
        {...going.props}
        title="Go on without these files"
        action="Go on"
        question={`Change place without ${files(missing)}? Whoever opens ${them(missing)} reads that ${missing === 1 ? 'it is' : 'they are'} not there. Wica keeps looking for ${them(missing)} in the former place.`}
      />
      <Confirm
        {...forgetting.props}
        title="Forget that place"
        action="Forget it"
        question={forgotten(forgetting.asked ?? 0, leaving)}
      />
    </WebView>
  )
}

/** What is lost with a place that is forgotten. */
function forgotten(alone: number, leaving: Leaving | null): string {
  const arriving = leaving?.arriving ?? 0
  return [
    'Forget the former place of the files? The copies in it stay there.',
    alone > 0 ? `${files(alone)} that only it holds will be lost to Wica for good.` : '',
    arriving > 0 ? `${files(arriving)} still on the way there will have to be added again.` : '',
  ]
    .filter((sentence) => sentence !== '')
    .join(' ')
}

function BucketForm(props: {
  readonly now: Bucket | null
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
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
    if (clean(endpoint) === '') return 'Give the address of the service.'
    if (clean(bucket) === '') return 'Give the name of the bucket.'
    if (clean(accessKeyId) === '') return 'Give the access key ID.'
    return clean(secretAccessKey) === '' && !kept ? 'Give the secret access key.' : null
  }
  return (
    <SettingForm
      label="An S3 service for the files"
      action={same ? 'Save' : 'Copy the files there'}
      saved={same ? 'Wica uses the new key.' : 'The bucket works, and Wica uses it.'}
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
        label="Address of the service"
        type="url"
        hint="Such as https://s3.eu-west-3.example.org. Write {bucket} where the name of the bucket goes, if your host puts it in the address."
        value={endpoint}
        onChange={(e) => setEndpoint(e.target.value)}
      />
      <TextInput label="Bucket" value={bucket} onChange={(e) => setBucket(e.target.value)} />
      <TextInput
        label="Region"
        hint="Such as eu-west-3. Leave it empty if your host names none."
        value={region}
        onChange={(e) => setRegion(e.target.value)}
      />
      <TextInput
        label="Access key ID"
        autoComplete="off"
        value={accessKeyId}
        onChange={(e) => setAccessKeyId(e.target.value)}
      />
      <SecretField
        label="Secret access key"
        hint={secretHint(kept, account && !now.key)}
        value={secretAccessKey}
        onChange={(e) => setSecretAccessKey(e.target.value)}
      />
      {same ? null : (
        <Help>
          Wica first writes, reads and removes a small file there. Nothing changes if that fails.
        </Help>
      )}
    </SettingForm>
  )
}

const styles = StyleSheet.create({
  sheet: { gap: space[3] },
  focusable: { outlineWidth: 0 },
})
