// Giving to the commons (ADR 0015), on the official Wica only: the person gives their
// conversations under the association's text, at the version they read.

import type { ContributorView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Switch } from '@workers-intelligence-commons/components'
import { Aside, Failure, Heading, Paragraphs, Stack } from '../ui/kit.tsx'
import { Loaded, useChanges } from './frame.tsx'

export function Commons() {
  const setting = useResource((c) => c.contributor())
  return (
    <Loaded resource={setting} label="Loading the commons">
      {(value) => <Setting setting={value} reload={setting.reload} />}
    </Loaded>
  )
}

function Setting(props: {
  readonly setting: ContributorView
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const { setting } = props
  if (!setting.shown) return null
  const { text } = setting
  return (
    <Stack>
      <Switch
        label="Give my conversations to the commons"
        // It turns at once, and turns back if Wica could not do it.
        checked={setting.on !== changes.busy}
        onChange={() => {
          if (changes.busy) return
          const on = !setting.on
          void changes.run(
            () => client.setContributor(on ? { on, version: text.version } : { on }),
            (failure) =>
              failure._tag === 'OutdatedVersion'
                ? 'The text changed since you read it. Read it again before you turn this on.'
                : null,
          )
        }}
      />
      <Failure>{changes.failure}</Failure>
      <Heading level={3}>{text.title}</Heading>
      <Aside>Version {text.version}</Aside>
      <Paragraphs text={text.body} />
    </Stack>
  )
}
