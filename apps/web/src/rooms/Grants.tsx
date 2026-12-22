// What a Wicamarade may use besides its tools (ADR 0040): the machines, skills and model accesses
// its person chooses for it among those the person may use, and its own rules on tool calls. They
// sit in Settings, under its name, and a press gives one or takes it back. A
// Wicamarade that was given nothing of a kind uses all of that kind its person may use.

import type { GrantKind } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { AgentToolApprovals } from '../settings/ToolApprovals.tsx'
import { momentText } from '../settings/tree.ts'
import { Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { usesNow } from './gift.ts'
import type { Receiver } from './Tools.tsx'

const KINDS = [
  { kind: 'machine', list: 'machines', title: 'Machines' },
  { kind: 'skill', list: 'skills', title: 'Skills' },
  { kind: 'model', list: 'models', title: 'Models' },
] as const

/** The machines, skills and models of a Wicamarade, and its rules. */
export function AgentResources(props: { readonly receiver: Receiver }) {
  const { receiver } = props
  const client = useWicaClient()
  const notice = useNotice()
  const options = useResource((c) => c.agentResources(receiver.id), receiver.id)
  const agent = useResource((c) => c.agent(receiver.id), receiver.id)
  const [rules, setRules] = useState(false)
  const press = async (kind: GrantKind, id: string, take: boolean) => {
    const change = take ? client.takeFromAgent : client.giveToAgent
    const saved = await change(receiver.id, kind, id)
    if (!saved.ok) notice({ text: describe(saved.failure), warn: true })
    else void agent.reload()
  }
  if (options.state === 'loading' || agent.state === 'loading')
    return <Skeleton lines={1} label="Loading what it may use" />
  if (options.state === 'failed')
    return <Unread onRetry={options.reload}>{describe(options.failure)}</Unread>
  if (agent.state === 'failed')
    return <Unread onRetry={agent.reload}>{describe(agent.failure)}</Unread>
  const view = agent.value
  return (
    <WebView role="region" aria-label="What it may use" style={classes('wica-tray')}>
      <WebText style={classes('wica-tray-hint')}>
        {`Press what ${receiver.name} may use. A pressed one is one it uses.`}
      </WebText>
      {KINDS.map(({ kind, list, title }) => {
        const all = options.value[list]
        if (all.length === 0) return null
        return (
          <WebView key={kind} role="group" aria-label={title}>
            <WebText style={classes('wica-tray-hint')}>{title}</WebText>
            <WebView role="list" style={classes('wica-tray-tags')}>
              {all.map((resource) => {
                const { uses: on, until } = usesNow(view, kind, resource.id)
                return (
                  <WebView key={resource.id} role="listitem">
                    <Pressable
                      role="button"
                      aria-pressed={on}
                      aria-label={
                        on
                          ? `${resource.name}: ${receiver.name} uses it; press to take it back`
                          : `${resource.name}: press to give it to ${receiver.name}`
                      }
                      onPress={() => void press(kind, resource.id, on)}
                      style={classes(`wica-tool wic-focus${on ? ' wica-tool-on' : ''}`)}
                    >
                      <Icon name={on ? 'check' : 'plus'} size={16} />
                      <WebText style={classes('wica-tool-name')}>
                        {until === null
                          ? resource.name
                          : `${resource.name}, ${on ? '' : 'taken back '}until ${momentText(until)}`}
                      </WebText>
                    </Pressable>
                  </WebView>
                )
              })}
            </WebView>
          </WebView>
        )
      })}
      <Pressable
        role="button"
        aria-expanded={rules}
        onPress={() => setRules(!rules)}
        style={classes('wica-tool wic-focus')}
      >
        <Icon name={rules ? 'caret-down' : 'caret-right'} size={16} />
        <WebText style={classes('wica-tool-name')}>{`Rules of ${receiver.name}`}</WebText>
      </Pressable>
      {rules ? <AgentToolApprovals agentId={receiver.id} /> : null}
    </WebView>
  )
}
