// The tables of a reply, which fit the column: the page scrolls only down. A table wide enough for
// its columns is a grid whose cells wrap their text. Below 120 pixels per column it shows each row
// as a card, with each value under its column's name. The stylesheet decides by the width of the
// table's box and the number of columns the plugin below writes on the table, and shows the name
// of a cell's column from what the plugin writes on the cell.

/** The most columns the stylesheet tells apart: a table with more stacks as this many would. */
export const MOST_COLUMNS = 9

/** The part of an HTML tree (hast) this file reads and writes. */
export type HastNode = {
  readonly type: string
  readonly tagName?: string
  readonly value?: string
  properties?: Record<string, unknown>
  readonly children?: readonly HastNode[]
}

const textOf = (node: HastNode): string =>
  node.type === 'text' ? (node.value ?? '') : (node.children ?? []).map(textOf).join('')

const elements = (node: HastNode, tagName: string): HastNode[] =>
  (node.children ?? []).flatMap((child) =>
    child.type !== 'element' ? [] : child.tagName === tagName ? [child] : elements(child, tagName),
  )

/**
 * A rehype plugin that writes on each table its number of columns, as `data-columns`, and on each
 * cell the name of its column, as `data-label`.
 */
export function rehypeTableColumns() {
  return (tree: HastNode): void => {
    for (const table of elements(tree, 'table')) {
      const labels = elements(table, 'th').map(textOf)
      table.properties = {
        ...table.properties,
        dataColumns: String(Math.min(labels.length, MOST_COLUMNS)),
      }
      for (const row of elements(table, 'tr')) {
        const cells = (row.children ?? []).filter((c) => c.tagName === 'td')
        cells.forEach((cell, i) => {
          const label = labels[i]
          if (label !== undefined && label !== '')
            cell.properties = { ...cell.properties, dataLabel: label }
        })
      }
    }
  }
}
