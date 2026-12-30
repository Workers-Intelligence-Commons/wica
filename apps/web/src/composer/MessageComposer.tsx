// The one composer of Wica (ADR 0026): it writes a new conversation's first message, a reply, and
// the edit of an earlier message, with the model and the reasoning level of that message.

import { useWords } from '../language/i18n.ts'
import type {
  AnsweringModelView,
  ModelProviderView,
  ModelsView,
  ReasoningLevel,
} from '@workers-intelligence-commons/wica-client'
import type { Resource } from '@workers-intelligence-commons/wica-react'
import { Composer, TextInput, Tip } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { Pressable } from 'react-native'
import { Choice, Empty } from '../ui/kit.tsx'
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import {
  commentsOf,
  draftOf,
  flightOf,
  keepComments,
  keepWritten,
  onComments,
  whileSent,
  writtenIn,
} from '../conversation/kept.ts'
import { writeInto } from '../ui/write-into.ts'
import { type SharedDraft, shareDraft } from './shared-draft.ts'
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
  saidWords,
  UNAVAILABLE,
} from './choice.ts'
import {
  commentedOn,
  type Comments,
  isOnItsWay,
  messageWith,
  NO_COMMENTS,
  putBack,
  takesComments,
  withoutPassage,
  withText,
  type Written,
} from './comments.ts'
import { takesWords } from './field.ts'
import { useFolded } from './fold.ts'
import { type Attached, detach, useAttached } from './attached.ts'
import { AttachButtons, AttachedFiles, useDropped } from './Attach.tsx'
import { Dictate } from '../voice/Dictate.tsx'
import type { VoiceAt } from '../voice/voice.ts'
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
  /**
   * What answers, for someone who may not choose it (ADR 0082): the composer says it, and offers no
   * choice. `null` where nobody can tell, as in a channel, where each Wicamarade has its own model;
   * absent, the person chooses.
   */
  readonly answersWith?: AnsweringModelView | null | undefined
  readonly onSend: (text: string, files: readonly Attached[]) => Promise<void>
  /** Where a voice would write down the message, for the button that dictates; it needs a `draft`. */
  readonly speaks?: VoiceAt
  /** The button that talks out loud with whoever answers, before the one that dictates. */
  readonly talk?: ReactNode
  /** Whether a photo or a file may go with the message; it needs a `draft`. */
  readonly attaches?: boolean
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
  /** What stands at the bottom of the field, such as the person's own buttons. */
  readonly buttons?: ReactNode
  /** Whether it is the field of a room, one row on a phone until the person goes to it. */
  readonly folds?: boolean
}) {
  const t = useWords()

  const models = props.models.state === 'ready' ? props.models.value : null
  const { draft, focus, onCancel } = props
  const zone = useRef<unknown>(null)
  const place = props.attaches === true ? draft : undefined
  const files = useAttached(place)
  const comes = useDropped(zone, place)
  /** What the field starts from, and which field this is: another one takes other words. */
  const [begun, setBegun] = useState(() => {
    if (props.defaultValue !== undefined) {
      // An edit starts from the whole message: its last words are the field's.
      const stretches = stretchesOf(props.defaultValue)
      const last = stretches.at(-1)!
      const comments = { before: stretches.slice(0, -1), about: last.about }
      return { field: 0, text: last.text, comments, kept: '', sent: false }
    }
    if (draft === undefined)
      return { field: 0, text: undefined, comments: NO_COMMENTS, kept: '', sent: false }
    const kept = writtenIn(draft)
    const flight = flightOf(draft)
    // What is on its way from a field that left the page is not written again in this one.
    const sent = flight !== undefined && isOnItsWay(flight.sent, kept)
    return {
      field: 0,
      text: sent ? undefined : kept.field,
      comments: sent ? NO_COMMENTS : kept.comments,
      /** What was kept then. */
      kept: kept.field,
      sent,
    }
  })
  /** Whether the field holds words, which take the files along. */
  const [worded, setWorded] = useState(() => (begun.text ?? '').trim() !== '')
  const [comments, setComments] = useState<Comments>(begun.comments)
  const latest = useRef(comments)
  const commented = comments.before.length > 0 || comments.about !== null
  const folded = useFolded(
    zone,
    props.folds === true ? draft : undefined,
    worded || commented || files.length > 0 || comes,
  )
  const field = useCallback(
    () =>
      (zone.current as HTMLElement | null)?.querySelector<HTMLTextAreaElement>(
        '.wic-composer-field',
      ) ?? null,
    [],
  )
  const shared = useRef<SharedDraft | null>(null)
  const show = useCallback((next: Comments) => {
    latest.current = next
    setComments(next)
  }, [])
  const comment = useCallback(
    (next: Comments) => {
      show(next)
      if (draft !== undefined) keepComments(draft, next)
    },
    [draft, show],
  )
  useEffect(() => {
    if (draft === undefined) return
    if (begun.sent) keepComments(draft, latest.current)
    const heard = onComments(draft, show)
    // A tab the browser put to sleep heard nothing of what the others changed.
    const element = zone.current as HTMLElement | null
    const read = () => {
      const kept = commentsOf(draft)
      if (JSON.stringify(kept) !== JSON.stringify(latest.current)) show(kept)
    }
    window.addEventListener('focus', read)
    element?.addEventListener('focusin', read)
    // Drawn before React hears of the letter typed, the field would lose it.
    const typed = () => void setTimeout(read)
    element?.addEventListener('input', typed)
    return () => {
      heard()
      window.removeEventListener('focus', read)
      element?.removeEventListener('focusin', read)
      element?.removeEventListener('input', typed)
    }
  }, [draft, begun, show])
  /** Changes the passages and the words of the field together, and goes on in the field. */
  const rewrite = useCallback(
    (change: (now: Written) => Written) => {
      const element = field()
      if (element === null) return
      if (draft !== undefined) show(commentsOf(draft))
      shared.current?.meet()
      const next = change({ comments: latest.current, field: element.value })
      comment(next.comments)
      element.focus({ preventScroll: true })
      writeInto(element, next.field, next.field.length, next.field.length)
      shared.current?.meet()
    },
    [comment, draft, field, show],
  )
  useEffect(
    () =>
      draft === undefined
        ? undefined
        : takesComments(draft, (ref) => rewrite((now) => commentedOn(now, ref))),
    [draft, rewrite],
  )
  useEffect(
    () =>
      draft === undefined
        ? undefined
        : takesWords(draft, (change) => rewrite((now) => ({ ...now, field: change(now.field) }))),
    [draft, rewrite],
  )
  // The design system's composer holds its own text, so what is typed is kept from its field.
  useEffect(() => {
    const element = field()
    if (element === null || draft === undefined) return
    const its = shareDraft(element, draft, begun.kept)
    shared.current = its
    return () => {
      its.stop()
      shared.current = null
    }
  }, [draft, begun, field])
  // What was sent comes back, before what was written since, when Wica did not take it.
  useEffect(() => {
    const flight = draft === undefined ? undefined : flightOf(draft)
    if (draft === undefined || flight === undefined) return
    let here = true
    flight.done.catch(() => {
      if (!here) return
      shared.current?.meet()
      const next = putBack(flight.sent, {
        comments: latest.current,
        field: field()?.value ?? '',
      })
      keepWritten(draft, next)
      setBegun((now) => ({
        ...now,
        field: now.field + 1,
        text: next.field,
        kept: draftOf(draft),
        sent: false,
      }))
    })
    return () => {
      here = false
    }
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
  useEffect(() => {
    const element = zone.current as HTMLElement | null
    if (element === null) return
    const read = () => setWorded(field()?.value.trim() !== '')
    read()
    // React reads the field after this listener: drawn before it did, the field would take back what
    // was just typed.
    let soon: ReturnType<typeof setTimeout> | undefined
    const later = () => {
      clearTimeout(soon)
      soon = setTimeout(read)
    }
    element.addEventListener('input', later)
    return () => {
      clearTimeout(soon)
      element.removeEventListener('input', later)
    }
  }, [field, begun])
  const post = async (sent: Written) => {
    const done = props.onSend(messageWith(sent), files).then(() => {
      if (place !== undefined) detach(place, files)
    })
    await (draft === undefined ? done : whileSent(draft, sent, done))
    // The field then drops what was sent by itself, which no input says.
    setTimeout(() => {
      shared.current?.meet()
      setWorded(field()?.value.trim() !== '')
    })
  }
  return (
    <WebView
      ref={zone as never}
      {...explains('composer')}
      style={classes(
        `wica-explain-zone${commented ? ' wica-commenting' : ''}${comes ? ' wica-dropping' : ''}${folded ? ' wica-folded' : ''}`,
      )}
    >
      <PassagesWritten
        comments={comments}
        onText={(index, text) => comment(withText(latest.current, index, text))}
        onRemove={(index) => rewrite((now) => withoutPassage(now, index))}
        onDone={() => field()?.focus()}
      />
      {place === undefined ? null : (
        <AttachedFiles
          place={place}
          files={files}
          onSend={
            worded || commented
              ? undefined
              : // What went wrong is told where the message is sent.
                () => post({ comments: NO_COMMENTS, field: '' }).catch(() => {})
          }
        />
      )}
      <Composer
        label={props.label ?? t('composer:message')}
        placeholder={props.placeholder}
        key={begun.field}
        defaultValue={begun.text}
        sendLabel={props.sendLabel}
        running={props.running}
        onStop={props.onStop}
        onCancel={props.onCancel}
        onSend={(text) => post({ comments: latest.current, field: text })}
        tools={
          <>
            {props.answersWith === undefined ? (
              <ModelChoice models={models} choice={props.choice} />
            ) : props.answersWith === null ? null : (
              <ModelSaid model={props.answersWith} />
            )}
            {place === undefined ? null : <AttachButtons place={place} />}
            {props.talk}
            {draft === undefined || props.speaks === undefined ? null : (
              <Dictate at={props.speaks} place={draft} />
            )}
            {props.buttons}
          </>
        }
      />
    </WebView>
  )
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
  const t = useWords()

  const words = buttonWords(props.models, props.choice)
  return (
    <Popover
      label={t('composer:modelAndReasoning')}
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

/**
 * The model that answers and its thinking level, in the words of the button, for someone who does
 * not choose them.
 */
export function ModelSaid({ model }: { readonly model: AnsweringModelView }) {
  const words = saidWords(model)
  return (
    <WebView
      {...explains('model-said')}
      role="note"
      tabIndex={0}
      aria-label={words.label}
      style={classes('wica-model-said wic-tipped wic-tip-up wic-focus')}
    >
      <ProviderLogo provider={model.provider} />
      <WebText style={classes('wica-model-button-words')}>{words.text}</WebText>
      <Tip>{words.label}</Tip>
    </WebView>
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
  const t = useWords()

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
        label={t('composer:filterTheModels')}
        className="wica-model-filter"
        value={filter}
        placeholder={t('composer:findAModelOrAProvider')}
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
          <WebView
            role="tablist"
            aria-label={t('composer:providers')}
            style={classes('wica-model-rail')}
          >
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
          <Empty style={classes('wica-model-empty')}>{t('composer:nothingMatches')}</Empty>
        ) : (
          <WebView
            role="listbox"
            nativeID={listId}
            aria-label={
              column && !filtering
                ? t('composer:modelsOf', { provider: shownProvider })
                : t('composer:model')
            }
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
            label={t('composer:reasoning')}
            options={[
              { value: 'default', label: t('composer:default') },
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
