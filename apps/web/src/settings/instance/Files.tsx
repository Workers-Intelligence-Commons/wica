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

type Bucket = Extract<FilesPlaceView, { kind: 's3' }>

const nameOf = (place: FilesPlaceView) =>
  place.kind === 'here' ? 'Where this Wica runs' : `The bucket ${place.bucket}`
const inWords = (place: FilesPlaceView) =>
  place.kind === 'here' ? 'where this Wica runs' : `the bucket ${place.bucket}`
const files = (count: number) => (count === 1 ? '1 file' : `${count} files`)

export function Files({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const notice = useNotice()
  const { use, next, leaving } = settings.files
  const [setting, setSetting] = useState(false)
  /** The change was asked for on this page, whose form or window held the focus. */
  const [asked, setAsked] = useState(false)
  const button = useFocusBack(setting)
  const check = useCheck('files', use.kind === 's3', JSON.stringify(use))
  const back = useConfirm(
    () => client.keepFilesHere(),
    async () => {
      setAsked(true)
      await reload()
    },
  )
  const moving = next !== null || leaving !== null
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
      {setting || moving ? null : (
        <Problem
          check={check}
          meanwhile="Until then, files cannot be opened or added. None is lost."
          onChange={() => setSetting(true)}
        />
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
      {setting && !moving ? (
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

/** A change of place under way: how far it is, why it waits, and the way to give it up. */
function Moving({ settings, reload, focused }: InstanceSection & { readonly focused: boolean }) {
  // The sheet itself, and not its button, which a key held on Save would press.
  const sheet = useFocusWhenOpen<HTMLElement>(focused)
  const client = useWicaClient()
  const changes = useChanges(reload)
  const { next, leaving, problem, use } = settings.files
  const progress: InstanceSettingsView['files']['next'] = next
  const waits = problem !== null
  const said =
    progress !== null ? (
      <>
        <Row>
          <Status kind={waits ? 'waiting' : 'running'}>
            {progress.copied >= progress.total
              ? 'Checking that no file is left behind'
              : `${progress.copied} of ${files(progress.total)} copied to ${inWords(progress.place)}`}
          </Status>
        </Row>
        <P>
          {waits
            ? `${problem} Wica tries again by itself. Meanwhile every file still opens.`
            : 'Every file still opens meanwhile, and you may leave this page. Wica changes place a minute after the last one is there.'}
        </P>
      </>
    ) : leaving !== null ? (
      <>
        <Row>
          <Status kind={waits ? 'waiting' : 'running'}>{`Emptying ${inWords(leaving)}`}</Status>
        </Row>
        <P>
          {waits
            ? `${problem} Every file is safe ${use.kind === 'here' ? '' : 'in '}${inWords(use)}. If that place is gone for good, forget it: the copies in it stay there.`
            : 'Every file is in its new place. Wica removes the copies left in the former one.'}
        </P>
      </>
    ) : null
  return (
    <WebView ref={sheet} tabIndex={-1} style={styles.focusable}>
      <Sheet tone={waits ? 'red' : 'ochre'} title={waits ? 'Waiting' : 'Moving files'}>
        <View style={styles.sheet}>
          {said}
          <Failure>{changes.failure}</Failure>
          {progress !== null ? (
            <Row>
              <Button
                variant="quiet"
                busy={changes.busy}
                onClick={() => void changes.run(() => client.stopMovingFiles(), saidBy)}
                label="Stop, change nothing"
              />
            </Row>
          ) : waits ? (
            <Row>
              <Button
                variant="quiet"
                busy={changes.busy}
                onClick={() => void changes.run(() => client.leaveFilesService(), saidBy)}
                label="Forget that place"
              />
            </Row>
          ) : null}
        </View>
      </Sheet>
    </WebView>
  )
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
  const kept = same && now.accessKeyId === clean(accessKeyId)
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
      saved={same ? 'Wica uses the new key.' : 'The bucket works. Wica copies the files to it.'}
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
        hint={secretHint(kept)}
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
