import { pointsAttr } from './crab.ts'
import { drawObject, OBJECT_FRAME, type ObjectName } from './objects.ts'

export { drawObject, OBJECT_NAMES, type ObjectName } from './objects.ts'

// The room its paper takes around the frame, below what stands on the ground excepted.
const ROOM = 3

// An object of a room, in the inks of the current theme. Without `label` it is
// hidden from screen readers, for when its name is written beside it.
export function RoomObject(props: {
  readonly name: ObjectName
  readonly label?: string
  readonly className?: string
}) {
  const access = props.label
    ? { role: 'img', 'aria-label': props.label }
    : { 'aria-hidden': true as const }
  return (
    <svg
      className={props.className}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${-ROOM} ${-ROOM} ${OBJECT_FRAME.w + 2 * ROOM} ${OBJECT_FRAME.h + ROOM}`}
      focusable="false"
      {...access}
    >
      {drawObject(props.name).map((s, i) => (
        <polygon key={i} fill={`var(--${s.token})`} points={pointsAttr(s.points)} />
      ))}
    </svg>
  )
}
