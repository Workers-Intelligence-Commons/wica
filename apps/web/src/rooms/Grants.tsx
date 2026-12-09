// What a Wicamarade may use besides its tools (ADR 0040): the machines, skills and model accesses
// its person chooses for it among those the person may use, and its own rules on tool calls. They
// sit in the tray of its room, next to its tools, and a press gives one or takes it back. A
// Wicamarade that was given nothing of a kind uses all of that kind its person may use.

import type { AgentView, GrantableView } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { AgentToolApprovals } from '../settings/ToolApprovals.tsx'
import { Failure } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { toggled } from './gift.ts'
import type { Receiver } from './Tools.tsx'

type Kind = 'machines' | 'skills' | 'models'

const KINDS: readonly { readonly kind: Kind; readonly title: string }[] = [
  { kind: 'machines', title: 'Machines' },
  { kind: 'skills', title: 'Skills' },
  { kind: 'models', title: 'Models' },
]

/** The machines, skills and models of a Wicamarade, and its rules, in the tray of its room. */
export function AgentResources(props: { readonly receiver: Receiver }) {
  const { receiver } = props
  const client = useWicaClient()
  const notice = useNotice()
  const options = useResource((c) => c.agentResources(receiver.id), receiver.id)
  const agent = useResource((c) => c.agent(receiver.id), receiver.id)
  const [rules, setRules] = useState(false)
  const press = async (view: AgentView, kind: Kind, all: readonly GrantableView[], id: string) => {
    const saved = await client.updateAgent(receiver.id, { [kind]: toggled(view[kind], all, id) })
    if (!saved.ok) notice({ text: describe(saved.failure), warn: true })
    else void agent.reload()
  }
  if (options.state === 'loading' || agent.state === 'loading')
    return <Skeleton lines={1} label="Loading what it may use" />
  if (options.state === 'failed') return <Failure>{describe(options.failure)}</Failure>
  if (agent.state === 'failed') return <Failure>{describe(agent.failure)}</Failure>
  const view = agent.value
  return (
    <WebView role="region" aria-label="What it may use" style={classes('wica-tray')}>
      <WebText style={classes('wica-tray-hint')}>
        {`Press what ${receiver.name} may use. A pressed one is one it uses.`}
      </WebText>
      {KINDS.map(({ kind, title }) => {
        const all = options.value[kind]
        if (all.length === 0) return null
        const granted = view[kind]
        return (
          <WebView key={kind} role="group" aria-label={title}>
            <WebText style={classes('wica-tray-hint')}>{title}</WebText>
            <WebView role="list" style={classes('wica-tray-tags')}>
              {all.map((resource) => {
                const on = granted === null || granted.includes(resource.id)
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
                      onPress={() => void press(view, kind, all, resource.id)}
                      style={classes(`wica-tool wic-focus${on ? ' wica-tool-on' : ''}`)}
                    >
                      <Icon name={on ? 'check' : 'plus'} size={16} />
                      <WebText style={classes('wica-tool-name')}>{resource.name}</WebText>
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
