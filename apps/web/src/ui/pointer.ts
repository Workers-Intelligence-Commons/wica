// Whether the person types on a keyboard at hand. On a touch screen a field that takes the cursor
// by itself opens the screen's keyboard over the page, which nobody asked for.

export const typesHere = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches
