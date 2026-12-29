// What the pages where people come in share: fields that say what they lack, and what is wrong with
// an address or a new password.

import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { say } from '../language/i18n.ts'
import { typesHere } from '../ui/pointer.ts'
import { space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'

/**
 * What each field of a form lacks, by its name, said under the field itself: `check` takes what is
 * wrong now, moves the cursor to the first such field and answers whether nothing is.
 */
export function useFields() {
  const [wrong, setWrong] = useState<Readonly<Record<string, string>>>({})
  const box = useRef<HTMLElement>(null)
  const check = (found: Readonly<Record<string, string | null>>) => {
    const left = Object.fromEntries(
      Object.entries(found).filter((entry): entry is [string, string] => entry[1] !== null),
    )
    setWrong(left)
    if (Object.keys(left).length === 0) return true
    requestAnimationFrame(() =>
      box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    )
    return false
  }
  /** Writing in a field takes its message away. */
  const mend = (name: string) =>
    setWrong((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== name)))
  return { box, wrong, check, mend, clear: () => setWrong({}) }
}

/** The cursor goes to the first field of `box` as the form appears, where a keyboard is at hand. */
export function useFirstField(box: RefObject<HTMLElement | null>, on: boolean, form: string) {
  useEffect(() => {
    if (!on || !typesHere()) return
    box.current?.querySelector<HTMLElement>('input')?.focus()
  }, [box, on, form])
}

/** The fields of a form, one under the other. */
export function Form(props: {
  readonly box: RefObject<HTMLElement | null>
  readonly children: ReactNode
}) {
  return (
    <WebView ref={props.box as never} style={styles.form}>
      {props.children}
    </WebView>
  )
}

export const emailWrong = (email: string) =>
  email.trim() === ''
    ? say('signing:giveEmail')
    : /^[^\s@]+@[^\s@]+$/u.test(email.trim())
      ? null
      : say('signing:emailNotWhole')

export const nameWrong = (name: string) => (name.trim() === '' ? say('signing:giveName') : null)

/** The fewest characters Wica takes for a new password, and the most. */
export const PASSWORD_MIN = 15
export const PASSWORD_MAX = 128
export const passwordHint = () => say('signing:passwordHint', { min: PASSWORD_MIN })
/** The hint in the first language, until the settings of sign-in read `passwordHint` too. */
export const PASSWORD_HINT = passwordHint()

export const newPasswordWrong = (password: string) =>
  password === ''
    ? say('signing:choosePassword')
    : [...password].length < PASSWORD_MIN
      ? say('signing:passwordShort', { min: PASSWORD_MIN })
      : null

const styles = StyleSheet.create({ form: { gap: space[3] } })
