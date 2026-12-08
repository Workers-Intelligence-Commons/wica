// The contributor setting (ADR 0015): on the official instance only, the person gives their
// conversations to the commons under CC0, under the text they read, at its current version.

import type { ContributorView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Notice, Switch } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Failure, Heading, Paragraphs, Stack } from '../ui/kit.tsx'
import { Shown, useLoad } from './load.tsx'

export function Contributor() {
  const client = useWicaClient()
  const [loaded, reload] = useLoad(client.contributor)
  return (
    <Shown loaded={loaded} label="Loading the contributor setting">
      {(setting) => <Setting setting={setting} reload={reload} />}
    </Shown>
  )
}

function Setting(props: {
  readonly setting: ContributorView
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { setting } = props
  if (!setting.shown)
    return (
      <Notice title="Only on the official instance">
        Contributing conversations to the commons exists only on the association's own server. This
        server is yours: its whole database already is.
      </Notice>
    )
  const { text } = setting
  return (
    <Stack>
      <Heading level={3}>{text.title}</Heading>
      <Paragraphs text={text.body} />
      <Switch
        label="Give my conversations to the commons"
        hint={`Under this text, version ${text.version}. A conversation given stays given: CC0 cannot be withdrawn.`}
        checked={setting.on}
        disabled={busy}
        onChange={(e) => {
          setBusy(true)
          const on = e.target.checked
          void client
            .setContributor(on ? { on, version: text.version } : { on })
            .then(async (changed) => {
              setFailure(changed.ok ? null : describe(changed.failure))
              await props.reload()
              setBusy(false)
            })
        }}
      />
      <Failure>{failure}</Failure>
    </Stack>
  )
}
