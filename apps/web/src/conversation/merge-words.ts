// Two tabs of one browser that hold the same words begun, each changed on its side: both changes
// made one, so that neither erases the other. Pure.

/** The part of `base` that one side replaced, from `at` to `end`, and what it put there. */
type Change = { readonly at: number; readonly end: number; readonly put: string }

function changeOf(base: string, now: string): Change {
  const most = Math.min(base.length, now.length)
  let at = 0
  while (at < most && base[at] === now[at]) at++
  let kept = 0
  while (kept < most - at && base[base.length - 1 - kept] === now[now.length - 1 - kept]) kept++
  return { at, end: base.length - kept, put: now.slice(at, now.length - kept) }
}

/** What goes between two texts put at the same place, so that their words do not stick together. */
const between = (before: string, after: string) =>
  before === '' || after === '' || /\s$/u.test(before) || /^\s/u.test(after) ? '' : '\n\n'

export type Merged = {
  readonly text: string
  /** Where a place in the text of this side is in the merged one. */
  readonly placeOf: (place: number) => number
}

/**
 * `mine` with what `theirs` changed too since both were `base`. Put at the same place, the words of
 * this side come first, so that the person goes on with their sentence.
 */
export function mergeWords(base: string, mine: string, theirs: string): Merged {
  if (theirs === base || theirs === mine) return { text: mine, placeOf: (place) => place }
  const m = changeOf(base, mine)
  const t = changeOf(base, theirs)
  const grown = m.put.length - (m.end - m.at)
  /** What they changed, by its places in `mine`, in order. */
  const changes: Change[] = []
  if (t.at >= m.end) {
    const put = t.at === m.end ? between(m.put, t.put) + t.put : t.put
    changes.push({ at: t.at + grown, end: t.end + grown, put: mine === '' ? put.trimStart() : put })
  } else if (t.end <= m.at) {
    const put = t.end === m.at ? t.put + between(t.put, m.put) : t.put
    changes.push({ at: t.at, end: t.end, put })
  } else {
    const after = m.at + m.put.length
    changes.push({ at: Math.min(t.at, m.at), end: m.at, put: '' })
    changes.push({
      at: after,
      end: after + Math.max(0, t.end - m.end),
      put: between(m.put, t.put) + t.put,
    })
  }
  return {
    text: changes.reduceRight(
      (text, { at, end, put }) => text.slice(0, at) + put + text.slice(end),
      mine,
    ),
    placeOf: (place) =>
      changes.reduceRight(
        (now, { at, end, put }) =>
          now <= at ? now : now >= end ? now + put.length - (end - at) : at,
        place,
      ),
  }
}
