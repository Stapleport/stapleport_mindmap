import { ancestry } from '../tree.ts'
import { arrangeColumns, type Options } from './geometry.ts'

export function focusLayout(o: Options) {
  const path = ancestry(o.focus)
  const reference = o.focus === o.hit && o.related && !path.includes(o.related) ? o.related : undefined
  const boxes = arrangeColumns(o, {
    root: path[0]!, anchor: o.focus, bounded: true,
    children(n) {
      if (o.folded.has(n.id)) return []
      if (!reference) return n.children
      if (n === o.focus && !n.children.length) return [reference]
      if (n === reference) return []
      return n.children.filter(child => child !== reference)
    }
  })
  if (reference) for (const b of boxes) if (b.node === reference) b.related = true
  return boxes
}
