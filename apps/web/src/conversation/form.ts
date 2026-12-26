// What the person began to fill in on a sheet that asks them something: it is theirs until the
// answer goes, wherever the sheet shows and however often it closes, as a message begun is.

import { createContext, useContext, useState } from 'react'
import { formOf, keepForm } from './kept.ts'

/** Where the form of the sheet is kept: the request it answers. `null` keeps nothing. */
export const FormPlace = createContext<string | null>(null)

/** A secret stays in the page's memory: nothing writes it in the browser. */
const secrets = new Map<string, unknown>()
export const forgetSecrets = () => secrets.clear()

/** Forgets the form of a request, once it was answered. */
export function forgetForm(place: string) {
  keepForm(place, null)
  for (const key of secrets.keys()) if (key.startsWith(`${place} `)) secrets.delete(key)
}

/** State of a form, by its `name` there, that outlives the sheet. */
export function useForm<T>(
  name: string,
  none: T,
  secret = false,
): readonly [T, (change: (now: T) => T) => void] {
  const place = useContext(FormPlace)
  const [value, setValue] = useState<T>(() =>
    place === null
      ? none
      : (((secret ? secrets.get(`${place} ${name}`) : formOf(place)[name]) as T | undefined) ??
        none),
  )
  const change = (next: (now: T) => T) =>
    setValue((now) => {
      const then = next(now)
      if (place !== null && secret) secrets.set(`${place} ${name}`, then)
      else if (place !== null) keepForm(place, { ...formOf(place), [name]: then })
      return then
    })
  return [value, change]
}
