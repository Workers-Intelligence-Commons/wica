// A hand that trembles slides a little while it presses: that is still a press (ADR 0073).

/** How far a press may slide, in pixels, before it chooses words or drags a thing. */
export const SLIDE = 24

/** Whether a press that began at `from` went clearly beyond a slip of the hand. */
export const slid = (
  from: readonly [number, number] | null,
  to: { readonly clientX: number; readonly clientY: number },
) => from !== null && Math.hypot(to.clientX - from[0], to.clientY - from[1]) > SLIDE
