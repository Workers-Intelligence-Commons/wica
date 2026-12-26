// The one composer of Wica (ADR 0026): it writes a new conversation's first message, a reply, and
// the edit of an earlier message, with the model and the reasoning level of that message.

import type {
  ModelProviderView,
  ModelsView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import type { Resource } from '@workers-intelligence-commons/wica-react'
import { Composer, TextInput } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { Pressable } from 'react-native'
import { Choice, Empty } from '../ui/kit.tsx'
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import { commentsOf, draftOf, keepComments, keepDraft } from '../conversation/kept.ts'
import { Popover } from '@workers-intelligence-commons/components'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import {
  buttonWords,
  type Choice as Picked,
  groupModels,
  keptLevel,
  LEVEL_CHIPS,
  nameUnder,
  levelsOf,
  modelOf,
  modelOptions,
  UNAVAILABLE,
} from './choice.ts'
import {
  afterSending,
  commentedOn,
  type Comments,
  messageWith,
  NO_COMMENTS,
  takesComments,
  withoutPassage,
  withText,
  type Written,
} from './comments.ts'
import { PassagesWritten } from './Passages.tsx'
import { ProviderLogo } from './ProviderLogo.tsx'
import { explains } from '../explain/explanations.ts'

/** What the person chose for the next message: `null` leaves it to the conversation. */
export type Choice = Picked

export type ChoiceState = Choice & {
  readonly setModel: (model: string) => void
  readonly setReasoning: (level: ReasoningLevel | null) => void
}

/** A model and a level the person chose, the model named even when it was the default. */
export type Chosen = { readonly model: string; readonly reasoning: ReasoningLevel | null }

/**
 * The model and level of the next message, starting from `initial`, such as the conversation's
 * model. A new model keeps the chosen level only if it takes it. `chosen` hears each choice, as a
 * Wicamarade's room keeps it as the Wicamarade's from then on (ADR 0065).
 */
export function useChoice(
  models: ModelsView | null,
  initial: Choice,
  chosen?: (choice: Chosen) => void,
): ChoiceState {
  const [choice, setChoice] = useState(initial)
  return {
    ...choice,
    setModel: (model) => {
      const next = { model, reasoning: keptLevel(choice.reasoning, levelsOf(models, model)) }
      setChoice(next)
      chosen?.(next)
    },
    setReasoning: (reasoning) => {
      setChoice({ ...choice, reasoning })
      const model = choice.model ?? models?.default
      if (model !== undefined) chosen?.({ model, reasoning })
    },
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
  /** Where the message begun is kept until it is sent: a conversation's id, or `NEW_DRAFT`. */
  readonly draft?: string
  /**
   * When the field takes the cursor as it appears: `always`, or `keyboard`, only where a keyboard
   * is at hand, since on a touch screen the cursor would open one over the page.
   */
  readonly focus?: 'always' | 'keyboard'
}) {
  const models = props.models.state === 'ready' ? props.models.value : null
  const { draft, focus, onCancel } = props
  const zone = useRef<unknown>(null)
  const [begun] = useState(() => {
    if (props.defaultValue === undefined)
      return draft === undefined
        ? { field: undefined, comments: NO_COMMENTS }
        : { field: draftOf(draft), comments: commentsOf(draft) }
    // An edit starts from the whole message: its last words are the field's.
    const stretches = stretchesOf(props.defaultValue)
    const last = stretches.at(-1)!
    return { field: last.text, comments: { before: stretches.slice(0, -1), about: last.about } }
  })
  const [comments, setComments] = useState<Comments>(begun.comments)
  const latest = useRef(comments)
  const field = useCallback(
    () =>
      (zone.current as HTMLElement | null)?.querySelector<HTMLTextAreaElement>(
        '.wic-composer-field',
      ) ?? null,
    [],
  )
  const comment = useCallback(
    (next: Comments) => {
      latest.current = next
      setComments(next)
      if (draft !== undefined) keepComments(draft, next)
    },
    [draft],
  )
  /** Changes the passages and the words of the field together, and goes on in the field. */
  const rewrite = useCallback(
    (change: (now: Written) => Written) => {
      const element = field()
      if (element === null) return
      const next = change({ comments: latest.current, field: element.value })
      comment(next.comments)
      typeIn(element, next.field)
      element.focus({ preventScroll: true })
      element.setSelectionRange(next.field.length, next.field.length)
    },
    [comment, field],
  )
  useEffect(
    () =>
      draft === undefined
        ? undefined
        : takesComments(draft, (ref) => rewrite((now) => commentedOn(now, ref))),
    [draft, rewrite],
  )
  // The design system's composer holds its own text, so what is typed is kept from its field.
  useEffect(() => {
    const element = field()
    if (element === null || draft === undefined) return
    const keep = () => keepDraft(draft, element.value)
    element.addEventListener('input', keep)
    return () => element.removeEventListener('input', keep)
  }, [draft, field])
  useEffect(() => {
    if (focus === undefined || (focus === 'keyboard' && !matchMedia(KEYBOARD).matches)) return
    // After the page that closes a dialog gave the focus back to the dialog's button.
    const frame = requestAnimationFrame(() => {
      const element = field()
      // A field the person reached first keeps the caret or the selection they made there.
      if (element === null || element === document.activeElement) return
      element.focus({ preventScroll: true })
      element.setSelectionRange(element.value.length, element.value.length)
    })
    return () => cancelAnimationFrame(frame)
  }, [focus, field])
  const cancel = useRef(onCancel)
  cancel.current = onCancel
  // Escape leaves an edit, unless it closes the list of models first.
  useEffect(() => {
    const element = zone.current as HTMLElement | null
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && element?.querySelector('.wic-pop') === null) cancel.current?.()
    }
    element?.addEventListener('keydown', escape)
    return () => element?.removeEventListener('keydown', escape)
  }, [])
  return (
    <WebView
      ref={zone as never}
      {...explains('composer')}
      style={classes(
        `wica-explain-zone${comments.before.length > 0 || comments.about ? ' wica-commenting' : ''}`,
      )}
    >
      <PassagesWritten
        comments={comments}
        onText={(index, text) => comment(withText(latest.current, index, text))}
        onRemove={(index) => rewrite((now) => withoutPassage(now, index))}
        onDone={() => field()?.focus()}
      />
      <Composer
        label={props.label ?? 'Message'}
        placeholder={props.placeholder}
        defaultValue={begun.field}
        sendLabel={props.sendLabel}
        running={props.running}
        onStop={props.onStop}
        onCancel={props.onCancel}
        onSend={async (text) => {
          const sent = latest.current
          await props.onSend(messageWith({ comments: sent, field: text }))
          comment(afterSending(sent, latest.current))
          // What the person began to write since, in another tab, stays.
          if (draft !== undefined && draftOf(draft).trim() === text) keepDraft(draft, '')
        }}
        tools={<ModelChoice models={models} choice={props.choice} />}
      />
    </WebView>
  )
}

/** Writes in a field that holds its own text as a person would, so that it takes the words. */
function typeIn(element: HTMLTextAreaElement, words: string) {
  if (element.value === words) return
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, words)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A window with a mouse, wide enough not to be a phone's, where a keyboard is at hand. */
const KEYBOARD = '(hover: hover) and (pointer: fine) and (min-width: 768px)'

/**
 * The model and the thinking level of the next message, on a button that shows the logo of the
 * provider whose credit the call uses, the model's short name and the level in words, without
 * hovering (the wica-interface skill, "Shown or hidden"); a click opens the list.
 */
export function ModelChoice(props: {
  readonly models: ModelsView | null
  readonly choice: ChoiceState
}) {
  const words = buttonWords(props.models, props.choice)
  return (
    <Popover
      label="Model and reasoning"
      side="above"
      trigger={(open, toggle) => (
        <Pressable
          {...explains('model')}
          role="button"
          aria-label={words.label}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={props.models === null}
          onPress={toggle}
          style={classes('wic-picker-button wica-model-button wic-focus')}
        >
          {words.provider === null ? null : <ProviderLogo provider={words.provider} />}
          <WebText style={classes('wica-model-button-words')}>{words.text}</WebText>
        </Pressable>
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
 * The models, by provider: a field that keeps only those matching what is typed, the providers in
 * a column beside the models of the one shown where the width leaves room for it, and then the
 * reasoning levels of the chosen model as chips. A click on a model picks it for the next message.
 */
function ModelMenus(props: {
  readonly models: ModelsView | null
  readonly choice: ChoiceState
  readonly onPicked: () => void
}) {
  const { models, choice } = props
  const box = useRef<unknown>(null)
  const layout = useLayout()
  const listId = useId()
  /** What keeps only some of the models; a provider's name and a slash narrow to that provider. */
  const [filter, setFilter] = useState('')
  /** The provider the person chose in the column, over the one the chosen model belongs to. */
  const [picked, setPicked] = useState<string | null>(null)
  /** The model the keys rest on, which Enter picks. */
  const [active, setActive] = useState<string | null>(null)
  // Before the sheet takes its place, so that it is placed at the height it keeps: the room it
  // has on its side, less what the sheet holds around these models.
  useLayoutEffect(() => {
    const element = box.current as HTMLElement | null
    if (!element) return
    // The room is measured from the button that opened the sheet, which stays where it is,
    // rather than from the sheet, which its first layout may have placed anywhere.
    const anchor = element.closest('.wic-pop-anchor')?.firstElementChild ?? element
    const measured = listRoom(anchor.getBoundingClientRect(), innerHeight)
    element.style.setProperty('--wica-list-room', `${measured.height}px`)
  }, [])
  if (models === null) return null
  const shown = choice.model ?? modelOf(models, null)?.id ?? models.default
  const options = modelOptions(models, shown)
  const providers = new Map<string, ModelProviderView>(
    models.models.map((m) => [m.provider.name, m.provider]),
  )
  const logo = (name: string): ModelProviderView =>
    providers.get(name) ?? { id: name, name, logo: null }
  const all = groupModels(options, '')
  const filtering = filter.trim() !== ''
  const matches = filtering ? groupModels(options, filter) : all
  // A phone has no room for a column of providers, so every group is named above its models.
  const column = layout !== 'phone' && all.length > 1
  // The column opens on the provider of the model in use, or on the first one.
  const chosen = all.find((group) => group.models.some((model) => model.value === shown))?.name
  const shownProvider = picked ?? chosen ?? all[0]?.name ?? ''
  const groups = column && !filtering ? matches.filter((g) => g.name === shownProvider) : matches
  const flat = groups.flatMap((group) => group.models)
  // The keys rest on the model in use until the person moves them.
  const activeModel = flat.some((model) => model.value === active)
    ? active
    : (flat.find((model) => model.value === shown)?.value ?? flat[0]?.value ?? null)
  const levels = levelsOf(models, choice.model)
  const pick = (value: string) => {
    choice.setModel(value)
    if (levelsOf(models, value).length === 0) props.onPicked()
  }
  /** Moves the model the keys rest on, and keeps it in sight. */
  const step = (by: number) => {
    if (flat.length === 0) return
    const at = Math.max(
      0,
      flat.findIndex((model) => model.value === activeModel),
    )
    const next = flat[(at + by + flat.length) % flat.length]?.value ?? null
    setActive(next)
    if (next !== null)
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' })
  }
  /** What the filter field takes: the arrows move, or switch providers, and Enter picks. */
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const { key } = event
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      step(key === 'ArrowDown' ? 1 : -1)
    } else if (key === 'Enter') {
      event.preventDefault()
      if (activeModel !== null) pick(activeModel)
    } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && column && !filtering) {
      event.preventDefault()
      const at = all.findIndex((group) => group.name === shownProvider)
      const next = all[(at + (key === 'ArrowLeft' ? -1 : 1) + all.length) % all.length]
      if (next === undefined) return
      setPicked(next.name)
      setActive(next.models[0]?.value ?? null)
    }
  }
  const showProvider = (name: string) => {
    setPicked(name)
    setFilter('')
    setActive(all.find((group) => group.name === name)?.models[0]?.value ?? null)
  }
  return (
    <WebView ref={box as never} style={classes('wica-model-choice')}>
      <TextInput
        label="Filter the models"
        className="wica-model-filter"
        value={filter}
        placeholder="Find a model or a provider"
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeModel === null ? undefined : `${listId}-${activeModel}`}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setFilter(event.target.value)
          setActive(null)
        }}
        onKeyDown={onKey}
      />
      <WebView style={classes('wica-model-body')}>
        {column ? (
          <WebView role="tablist" aria-label="Providers" style={classes('wica-model-rail')}>
            {all.map((group) => {
              const on = group.name === shownProvider && !filtering
              return (
                <Pressable
                  key={group.name}
                  role="tab"
                  aria-selected={on}
                  aria-controls={listId}
                  onPress={() => showProvider(group.name)}
                  style={classes(
                    on ? 'wica-model-tab wica-model-tab-on wic-focus' : 'wica-model-tab wic-focus',
                  )}
                >
                  <ProviderLogo provider={logo(group.name)} />
                  <WebText style={classes('wica-model-tab-name')}>{group.name}</WebText>
                  <WebText style={classes('wica-model-count')}>{`${group.models.length}`}</WebText>
                </Pressable>
              )
            })}
          </WebView>
        ) : null}
        {flat.length === 0 ? (
          <Empty style={classes('wica-model-empty')}>Nothing matches.</Empty>
        ) : (
          <WebView
            role="listbox"
            nativeID={listId}
            aria-label={column && !filtering ? `${shownProvider} models` : 'Model'}
            style={classes('wica-model-list')}
          >
            {groups.map((group) => (
              <WebView key={group.name} style={classes('wica-model-group')}>
                {column && !filtering ? null : (
                  <WebView style={classes('wica-model-provider')}>
                    {group.name === UNAVAILABLE ? null : (
                      <ProviderLogo provider={logo(group.name)} />
                    )}
                    <WebText style={classes('wica-model-provider-name')}>{group.name}</WebText>
                  </WebView>
                )}
                {group.models.map((option) => {
                  const on = option.value === shown
                  return (
                    <Pressable
                      key={option.value}
                      role="option"
                      aria-selected={on}
                      nativeID={`${listId}-${option.value}`}
                      onPress={() => pick(option.value)}
                      style={classes(
                        [
                          'wica-model',
                          option.value === activeModel ? 'wica-model-active' : '',
                          on ? 'wica-model-on' : '',
                          'wic-focus',
                        ]
                          .filter(Boolean)
                          .join(' '),
                      )}
                    >
                      <WebText style={classes('wica-model-name')}>
                        {nameUnder(group.name, option.label)}
                      </WebText>
                      {on ? <Icon name="check" size={16} /> : null}
                    </Pressable>
                  )
                })}
              </WebView>
            ))}
          </WebView>
        )}
      </WebView>
      {levels.length === 0 ? null : (
        <WebView style={classes('wica-model-levels')}>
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
        </WebView>
      )}
    </WebView>
  )
}
