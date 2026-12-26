import { crabClass, drawCrab, partClass, pointsAttr, type CrabOptions } from './crab.ts'

export interface CrabProps extends CrabOptions {
  // The agent's id. Ignored for the house crab and the blank one.
  seed?: string
}

// The Wica crab, drawn in the inks of the current theme, like the Mark.
export function Crab({ seed = '', size = 32, label, ...options }: CrabProps) {
  const d = drawCrab(seed, { ...options, size })
  const access = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true }
  return (
    <svg
      className={crabClass(d)}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={d.viewBox}
      width={d.width}
      height={d.height}
      data-state={d.state}
      {...access}
    >
      {d.scraps.map((s, i) => (
        <polygon
          key={i}
          className={s.part && partClass(s.part)}
          fill={`var(--${s.token})`}
          points={pointsAttr(s.points)}
        />
      ))}
    </svg>
  )
}
