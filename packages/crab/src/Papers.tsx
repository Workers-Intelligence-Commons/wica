// The things a shelf holds (ADR 0073), cut in paper like the crabs: a text on its clipboard, a kept
// page held by a pin, a file held by a paper clip, and a cardboard folder whose papers stick out.
// Each is drawn in the inks of the current theme. They say nothing, so a screen reader passes them
// by: the name of the thing is written under it.

import type { ReactNode } from 'react'

export type PaperKind = 'text' | 'page' | 'file' | 'folder'

/** The width of the drawing, which `SHEET` lines share, in its own units. */
const WIDTH = 96
const HEIGHT = 108

/** A strip cut by hand: its ends lean, one way then the other. */
const strip = (x: number, y: number, width: number, height: number, turn: number) => {
  const lean = turn % 2 === 0 ? 1.5 : -1.5
  return `${x},${y + 0.6} ${x + width},${y - (turn % 3) * 0.4} ${x + width - lean},${y + height} ${x + lean},${y + height - 0.5}`
}

/**
 * The lines a text makes on its sheet, as shares of the width: each holds as many words as fit, so
 * a short text looks short and two texts do not look the same.
 */
export function linesOf(words: string, most = 7): number[] {
  const lines: number[] = []
  let length = 0
  const close = () => {
    if (length > 0) lines.push(Math.min(1, length / 15))
    length = 0
  }
  for (const word of words.split(/\s+/u).filter(Boolean)) {
    if (length > 0 && length + word.length > 15) close()
    if (lines.length === most) return lines
    length += word.length + 1
  }
  close()
  return lines.slice(0, most)
}

function Lines(props: { readonly of: readonly number[]; readonly y: number }) {
  return props.of.map((share, i) => (
    <polygon
      key={i}
      fill={i === 0 ? 'var(--ink)' : 'var(--line-strong)'}
      points={strip(24, props.y + i * 9, Math.max(8, share * 48), i === 0 ? 4.5 : 3, i)}
    />
  ))
}

function Clipboard(props: { readonly words: string }) {
  return (
    <>
      <polygon fill="var(--ink)" points="11,15 85,12 88,101 9,104" />
      <polygon fill="var(--paper)" points="17,21 80,19 82,95 16,97" />
      <Lines of={linesOf(props.words)} y={33} />
      <polygon fill="var(--ochre)" points="31,12 38,11 40,4 56,3 58,10 66,10 68,23 29,25" />
      <polygon fill="var(--on-ochre)" points="45,8 51,8 51,13 45,13" />
    </>
  )
}

function PinnedSheet() {
  return (
    <>
      <polygon fill="var(--line-strong)" points="14,13 87,18 82,104 9,98" />
      <polygon fill="var(--paper)" points="12,11 84,15 80,101 8,96" />
      <polygon fill="var(--ink)" points="21,31 72,34 71,41 20,38" />
      <polygon fill="var(--red-soft)" points="20,47 43,48 41,69 19,68" />
      <polygon fill="var(--line-strong)" points="50,50 71,51 71,54 50,53" />
      <polygon fill="var(--line-strong)" points="49,58 66,59 66,62 49,61" />
      <polygon fill="var(--ochre)" points="18,77 49,79 48,88 17,86" />
      <polygon fill="var(--red)" points="43,5 51,3 57,8 57,16 50,20 43,17 40,11" />
      <polygon fill="var(--on-red)" points="46,8 50,7 51,11 47,12" />
    </>
  )
}

function ClippedSheet() {
  return (
    <>
      <polygon fill="var(--line-strong)" points="16,12 66,10 86,29 84,103 13,101" />
      <polygon fill="var(--paper)" points="14,10 64,8 83,27 81,100 11,98" />
      <polygon fill="var(--line-strong)" points="64,8 83,27 63,29" />
      <path
        fill="var(--ink)"
        fillRule="evenodd"
        d="M24,2 L38,1 L42,5 L43,34 L38,39 L30,39 L26,35 L26,14 L30,14 L30,33 L32,35 L36,35 L39,32 L38,7 L36,5 L27,6 L25,8 L25,27 L21,27 L20,7 Z"
      />
    </>
  )
}

function Folder(props: { readonly holds: number; readonly open: boolean }) {
  const papers = Math.min(3, props.holds)
  const up = props.open ? 9 : 0
  return (
    <>
      <polygon fill="var(--ink)" points="7,27 11,17 38,15 43,24 89,22 90,100 6,102" />
      {papers > 2 ? (
        <polygon fill="var(--red-soft)" points={`20,${18 - up} 80,${14 - up} 84,80 18,82`} />
      ) : null}
      {papers > 1 ? (
        <polygon fill="var(--paper-raised)" points={`14,${24 - up} 74,${20 - up} 78,84 16,86`} />
      ) : null}
      {papers > 0 ? (
        <polygon fill="var(--paper)" points={`18,${29 - up} 83,${27 - up} 82,88 17,90`} />
      ) : null}
      <polygon
        fill="var(--ochre)"
        points={props.open ? '2,58 94,55 89,103 7,105' : '5,40 91,37 90,103 6,105'}
      />
      <polygon
        fill="var(--paper)"
        points={props.open ? '24,68 71,66 70,83 25,84' : '23,56 72,54 71,74 24,75'}
      />
      <polygon
        fill="var(--line-strong)"
        points={props.open ? '31,74 62,73 62,76 31,77' : '31,64 62,63 62,66 31,67'}
      />
    </>
  )
}

const drawing: Record<PaperKind, (props: PaperProps) => ReactNode> = {
  text: ({ words }) => <Clipboard words={words ?? ''} />,
  page: () => <PinnedSheet />,
  file: () => <ClippedSheet />,
  folder: ({ holds, open }) => <Folder holds={holds ?? 0} open={open === true} />,
}

export type PaperProps = {
  readonly kind: PaperKind
  /** The first words of a text, whose lengths its lines take. */
  readonly words?: string
  /** How many papers a folder holds. */
  readonly holds?: number
  /** Whether a folder is open. */
  readonly open?: boolean
  readonly className?: string
}

export function Paper(props: PaperProps) {
  return (
    <svg
      className={props.className}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      focusable="false"
    >
      {drawing[props.kind](props)}
    </svg>
  )
}
