// The one composer of Wica (ADR 0026): it writes a new conversation's first message, a reply, and
// the edit of an earlier message, with the model and the reasoning level of that message.

import type {
  ModelProviderView,
  ModelsView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import type { Resource } from '@workers-intelligence-commons/wica-react'
import { Composer, Picker } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { IconButton } from '../ui/IconButton.tsx'
import { Popover } from '../ui/Popover.tsx'
import { classes, WebView } from '../ui/web.ts'
import {
  keptLevel,
  LEVEL_NAMES,
  levelsOf,
  modelName,
  modelOf,
  modelOptions,
  UNAVAILABLE,
} from './choice.ts'
import { ProviderLogo } from './ProviderLogo.tsx'
import { explains } from '../explain/explanations.ts'

/** What the person chose for the next message: `null` leaves it to the conversation. */
export type Choice = {
  readonly model: string | null
  readonly reasoning: ReasoningLevel | null
}

export type ChoiceState = Choice & {
  readonly setModel: (model: string) => void
  readonly setReasoning: (level: ReasoningLevel | null) => void
}

/**
 * The model and level of the next message, starting from `initial`, such as the conversation's
 * model. A new model keeps the chosen level only if it takes it.
 */
export function useChoice(models: ModelsView | null, initial: Choice): ChoiceState {
  const [choice, setChoice] = useState(initial)
  return {
    ...choice,
    setModel: (model) =>
      setChoice((before) => ({
        model,
        reasoning: keptLevel(before.reasoning, levelsOf(models, model)),
      })),
    setReasoning: (reasoning) => setChoice((before) => ({ ...before, reasoning })),
  }
}

/** The choice as a message sends it: what the person left to the conversation is absent. */
export const sentChoice = (choice: Choice) => ({
  ...(choice.model === null ? {} : { model: choice.model }),
  ...(choice.reasoning === null ? {} : { reasoning: choice.reasoning }),
})

export function MessageComposer(props: {
  readonly models: Resource<ModelsView>
  readonly choice: ChoiceState
  readonly onSend: (text: string) => Promise<void>
  readonly running?: boolean
  readonly onStop?: () => void
  /** For an edit: the text it starts from, and how to leave it. */
  readonly defaultValue?: string
  readonly onCancel?: () => void
  readonly label?: string
  readonly placeholder?: string
  readonly sendLabel?: string
}) {
  const models = props.models.state === 'ready' ? props.models.value : null
  return (
    <WebView {...explains('composer')} style={classes('wica-explain-zone')}>
      <Composer
        label={props.label ?? 'Message'}
        placeholder={props.placeholder}
        defaultValue={props.defaultValue}
        sendLabel={props.sendLabel}
        running={props.running}
        onStop={props.onStop}
        onCancel={props.onCancel}
        onSend={props.onSend}
        tools={<ModelChoice models={models} choice={props.choice} />}
      />
    </WebView>
  )
}

/** The words of the model icon: the model and the level the next message goes with. */
export function choiceWords(models: ModelsView | null, choice: Choice): string {
  if (models === null) return 'Loading the models'
  const model = modelName(models, choice.model)
  const levels = levelsOf(models, choice.model)
  if (levels.length === 0) return `Model: ${model}`
  const level =
    choice.reasoning === null
      ? 'default reasoning'
      : LEVEL_NAMES[choice.reasoning].toLocaleLowerCase()
  return `Model: ${model}, ${level}`
}

/**
 * The model and the reasoning level of the next message, behind one icon whose tooltip names the
 * current choice (the wica-interface skill, "Shown or hidden"); a click opens both menus.
 */
function ModelChoice(props: { readonly models: ModelsView | null; readonly choice: ChoiceState }) {
  const words = choiceWords(props.models, props.choice)
  return (
    <Popover
      label="Model and reasoning"
      side="above"
      trigger={(open, toggle) => (
        <IconButton
          icon="cpu"
          label={`${words}. Change it.`}
          expanded={open}
          disabled={props.models === null}
          onPress={toggle}
        />
      )}
    >
      {() => <ModelMenus models={props.models} choice={props.choice} />}
    </Popover>
  )
}

/** The space a list keeps from the window's edge. */
const EDGE = 16

/**
 * Where the lists of models and levels open: toward the larger space, above or below their
 * button, and no taller than that space, so that every option stays inside the window.
 */
export function listRoom(
  box: { readonly top: number; readonly bottom: number },
  windowHeight: number,
): { readonly placement: 'above' | 'below'; readonly height: number } {
  const above = box.top - EDGE
  const below = windowHeight - box.bottom - EDGE
  return above >= below
    ? { placement: 'above', height: Math.max(0, above) }
    : { placement: 'below', height: Math.max(0, below) }
}

function ModelMenus(props: { readonly models: ModelsView | null; readonly choice: ChoiceState }) {
  const box = useRef<unknown>(null)
  const [room, setRoom] = useState<ReturnType<typeof listRoom>>({
    placement: 'above',
    height: 420,
  })
  // Once the sheet is in its place on the screen, which its own layout sets first.
  useEffect(() => {
    const element = box.current as HTMLElement | null
    if (!element) return
    const measured = listRoom(element.getBoundingClientRect(), innerHeight)
    setRoom(measured)
    element.style.setProperty('--wica-list-room', `${measured.height}px`)
  }, [])
  return (
    <WebView ref={box as never} style={classes('wica-model-choice')}>
      <ModelPicker models={props.models} choice={props.choice} placement={room.placement} />
      <ReasoningPicker models={props.models} choice={props.choice} placement={room.placement} />
    </WebView>
  )
}

function ModelPicker(props: {
  readonly models: ModelsView | null
  readonly choice: ChoiceState
  readonly placement: 'above' | 'below'
}) {
  const { models, choice } = props
  const shown = models ? (choice.model ?? modelOf(models, null)?.id ?? models.default) : null
  const options = models ? modelOptions(models, shown) : []
  const providers = new Map<string, ModelProviderView>(
    (models?.models ?? []).map((m) => [m.provider.name, m.provider]),
  )
  return (
    <Picker
      label="Model"
      placement={props.placement}
      placeholder="Loading the models"
      options={options}
      value={shown}
      onChange={choice.setModel}
      disabled={models === null}
      groupIcon={(group) => {
        const provider = providers.get(group)
        if (provider) return <ProviderLogo provider={provider} />
        return group === UNAVAILABLE ? null : (
          <ProviderLogo provider={{ id: group, name: group, logo: null }} />
        )
      }}
    />
  )
}

/** The level of the next message, among those its model takes; absent for a model that does not reason. */
function ReasoningPicker(props: {
  readonly models: ModelsView | null
  readonly choice: ChoiceState
  readonly placement: 'above' | 'below'
}) {
  const { choice } = props
  const levels = levelsOf(props.models, choice.model)
  if (levels.length === 0) return null
  const options = [
    { value: '', label: 'Default reasoning' },
    ...levels.map((level) => ({ value: level, label: LEVEL_NAMES[level] })),
  ]
  return (
    <Picker
      label="Reasoning"
      placement={props.placement}
      options={options}
      value={choice.reasoning ?? ''}
      onChange={(value) => choice.setReasoning(value === '' ? null : (value as ReasoningLevel))}
    />
  )
}
