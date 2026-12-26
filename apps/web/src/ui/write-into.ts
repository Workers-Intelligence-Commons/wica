// Words the page itself writes in a field the person may be in, such as those begun in another tab.

let writing = false
/** Whether the input heard now was written by the page, and not by the person. */
export const writesByItself = () => writing

/** Gives the field `text`, as if typed, with the cursor from `start` to `end`. */
export function writeInto(element: HTMLTextAreaElement, text: string, start: number, end: number) {
  // Past React, which holds the value of the field, so that it hears the change.
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, text)
  writing = true
  element.dispatchEvent(new Event('input', { bubbles: true }))
  writing = false
  element.setSelectionRange(start, end)
}
