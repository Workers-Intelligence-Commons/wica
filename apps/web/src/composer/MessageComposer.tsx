// The one composer of Wica (ADR 0026): it writes a new conversation's first message, a reply, and
// the edit of an earlier message, with the model and the reasoning level of that message.

import type {
  ModelProviderView,
  ModelsView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import type { Resource } from '@workers-intelligence-commons/wica-react'
import { Composer } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { Pressable } from 'react-native'
import { Choice } from '../ui/kit.tsx'
import { useEffect, useRef, useState } from 'react'
import { IconButton } from '../ui/IconButton.tsx'
import { Popover } from '../ui/Popover.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import {
  keptLevel,
  LEVEL_CHIPS,
  LEVEL_NAMES,
  nameUnder,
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
 * current choice (the wica-interface skill, "Shown or hidden"); a click opens the list.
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
      {(close) => <ModelMenus models={props.models} choice={props.choice} onPicked={close} />}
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

/**
 * The models, grouped by provider, as one list where a click picks the model and closes the menu,
 * then the reasoning levels of the chosen model, when it reasons, as chips.
 */
function ModelMenus(props: {
  readonly models: ModelsView | null
  readonly choice: ChoiceState
  readonly onPicked: () => void
}) {
  const { models, choice } = props
  const box = useRef<unknown>(null)
  // Once the sheet is in its place on the screen, which its own layout sets first.
  useEffect(() => {
    const element = box.current as HTMLElement | null
    if (!element) return
    // The room is measured from the button that opened the sheet, which stays where it is,
    // rather than from the sheet, which its first layout may have placed anywhere.
    const anchor = element.closest('.wica-pop-anchor')?.firstElementChild ?? element
    const measured = listRoom(anchor.getBoundingClientRect(), innerHeight)
    element.style.setProperty('--wica-list-room', `${measured.height}px`)
  }, [])
  if (models === null) return null
  const shown = choice.model ?? modelOf(models, null)?.id ?? models.default
  const options = modelOptions(models, shown)
  const providers = new Map<string, ModelProviderView>(
    models.models.map((m) => [m.provider.name, m.provider]),
  )
  const groups = [...new Set(options.map((o) => o.group))]
  const levels = levelsOf(models, choice.model)
  return (
    <WebView ref={box as never} style={classes('wica-model-choice')}>
      <WebView role="radiogroup" aria-label="Model" style={classes('wica-model-list')}>
        {groups.map((group) => {
          const provider = providers.get(group)
          return (
            <WebView key={group} style={classes('wica-model-group')}>
              <WebView style={classes('wica-model-provider')}>
                {group === UNAVAILABLE ? null : (
                  <ProviderLogo provider={provider ?? { id: group, name: group, logo: null }} />
                )}
                <WebText style={classes('wica-model-provider-name')}>{group}</WebText>
              </WebView>
              {options
                .filter((o) => o.group === group)
                .map((option) => {
                  const on = option.value === shown
                  return (
                    <Pressable
                      key={option.value}
                      role="radio"
                      aria-checked={on}
                      onPress={() => {
                        choice.setModel(option.value)
                        if (levelsOf(models, option.value).length === 0) props.onPicked()
                      }}
                      style={classes(
                        on ? 'wica-model wica-model-on wic-focus' : 'wica-model wic-focus',
                      )}
                    >
                      <WebText style={classes('wica-model-name')}>
                        {nameUnder(group, option.label)}
                      </WebText>
                      {on ? <Icon name="check" size={16} /> : null}
                    </Pressable>
                  )
                })}
            </WebView>
          )
        })}
      </WebView>
      {levels.length === 0 ? null : (
        <Choice
          label="Reasoning"
          options={[
            { value: 'default', label: 'Default' },
            ...levels.map((level) => ({ value: level, label: LEVEL_CHIPS[level] })),
          ]}
          value={choice.reasoning ?? 'default'}
          onChange={(value) =>
            choice.setReasoning(value === 'default' ? null : (value as ReasoningLevel))
          }
        />
      )}
    </WebView>
  )
}
