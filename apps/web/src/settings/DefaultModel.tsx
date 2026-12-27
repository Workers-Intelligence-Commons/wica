// The model used by default at one level (ADR 0065): the person's own and an organization's, and
// this Wica's, which their administrators set with the same button as the composer's.

import type {
  ClientResult,
  DefaultModelView,
  ModelAccessOwner,
  ModelsView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import { useEffect, useState } from 'react'
import { useModels, useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { type Choice, keptLevel, levelsOf } from '../composer/choice.ts'
import { type ChoiceState, ModelChoice } from '../composer/MessageComposer.tsx'
import { Failure, Heading, Help, P, Row, Stack } from '../ui/kit.tsx'
import { Loaded, type Scope, useChanges } from './frame.tsx'

const ownerOfScope = (scope: Scope): ModelAccessOwner =>
  scope.kind === 'organization' ? { kind: 'organization', id: scope.id } : scope

/** Whose Wicamarades use the level's model, in the words of its section. */
function whose(scope: Scope): string {
  switch (scope.kind) {
    case 'person':
      return 'Your Wicamarades that have no model of their own answer with this one. Picking a model in a Wicamarade’s room gives that Wicamarade its own.'
    case 'organization':
      return `The Wicamarades of ${scope.name} that have no model of their own answer with this one.`
    case 'instance':
      return 'Wicamarades with no model of their own, whose person or organization chose none, answer with this one.'
  }
}

/** Where the model comes from while the level sets none. */
function fromWhere(view: DefaultModelView, scope: Scope): string {
  switch (view.used.level) {
    case 'instance':
      return 'Until you pick one, this Wica chooses it.'
    case 'reachable':
      if (scope.kind === 'instance')
        return 'Until you pick one, the first model that this Wica gives everyone answers.'
      return scope.kind === 'organization'
        ? `Nobody chose one, so the first model that ${scope.name} or this Wica reaches answers.`
        : 'Nobody chose one, so the first model you or this Wica reach answers.'
    default:
      return 'No access reaches a model yet, so the Test provider answers with replies written in advance.'
  }
}

export function DefaultModel(props: { readonly scope: Scope }) {
  const { scope } = props
  const owner = ownerOfScope(scope)
  const key = owner.kind === 'organization' ? `organization:${owner.id}` : owner.kind
  const view = useResource((client) => client.defaultModel(owner), key)
  const own = useModels(owner.kind === 'organization' ? owner.id : undefined)
  // Everyone's comes from what everyone reaches, not from what the administrator reaches.
  const everyones = useResource(
    (client): ClientResult<ModelsView | null> =>
      owner.kind === 'instance'
        ? client.everyonesModels()
        : Promise.resolve({ ok: true, value: null }),
    owner.kind,
  )
  const models = owner.kind === 'instance' ? everyones : own
  const organization = scope.kind === 'organization' ? scope.name : undefined
  return (
    <Stack>
      <Heading level={3}>Model used by default</Heading>
      <P>{whose(scope)}</P>
      <Loaded
        resource={view}
        label="Loading the model used by default"
        {...(organization ? { organization } : {})}
      >
        {(value) =>
          models.state === 'ready' && models.value !== null ? (
            <Level
              scope={scope}
              owner={owner}
              view={value}
              models={models.value}
              reload={async () => {
                await view.reload()
                await models.reload()
              }}
            />
          ) : null
        }
      </Loaded>
    </Stack>
  )
}

/** The button that picks the level's model, and the way back to the levels above. */
function Level(props: {
  readonly scope: Scope
  readonly owner: ModelAccessOwner
  readonly view: DefaultModelView
  readonly models: ModelsView
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const { own } = props.view
  const organization = props.scope.kind === 'organization' ? props.scope.name : undefined
  const changes = useChanges(props.reload, organization)
  // What the person picked shows at once, and what Wica keeps replaces it once read again: the
  // list stays open meanwhile, so that the level can be picked after the model.
  const kept: Choice = { model: own?.model ?? null, reasoning: own?.reasoning ?? null }
  const [picked, setPicked] = useState(kept)
  useEffect(() => setPicked(kept), [kept.model, kept.reasoning])
  const keep = (next: { readonly model: string; readonly reasoning: ReasoningLevel | null }) => {
    setPicked(next)
    void changes.run(() =>
      client.setDefaultModel({ ...next, reasoning: next.reasoning ?? 'default' }, props.owner),
    )
  }
  const choice: ChoiceState = {
    ...picked,
    setModel: (model) =>
      keep({ model, reasoning: keptLevel(picked.reasoning, levelsOf(props.models, model)) }),
    setReasoning: (reasoning) => keep({ model: picked.model ?? props.models.default, reasoning }),
  }
  return (
    <Stack>
      <Row>
        <ModelChoice models={props.models} choice={choice} />
        {own === null ? null : (
          <Button
            variant="quiet"
            busy={changes.busy}
            onClick={() => void changes.run(() => client.setDefaultModel({}, props.owner))}
            label="Let Wica choose"
          />
        )}
      </Row>
      {own === null ? <Help>{fromWhere(props.view, props.scope)}</Help> : null}
      {changes.failure ? <Failure>{changes.failure}</Failure> : null}
    </Stack>
  )
}
