import { geometry, type Box, type Options } from './geometry.ts'
import type { Topic } from '../tree.ts'

type Branch = { box: Box, children: Branch[], height: number, childrenHeight: number }
type CatalogOptions = Options & { mode: 'dynamic' | 'level', level: number, zoom: number, fit: boolean }

// The catalog is a root, optional folders and map links. Measure against the
// physical viewport so a manual zoom scales the same columns without reflow.
export function catalogLayout(o: CatalogOptions, root: Topic) {
  const grid = geometry(o)
  const link = Math.max(30, grid.link)
  const columns = root.children.some(node => node.children.length) ? 3 : 2
  const available = o.width - 2 * grid.margin
  const maxWidth = Math.max(132, Math.min(248, Math.floor((available / .8 - (columns - 1) * link) / columns)))
  let width = Math.min(148, maxWidth), lastColumn = 0
  const expanded = new Set<string>()

  function measure(node: Topic): Branch {
    const box = grid.box(node, undefined, undefined, maxWidth)
    width = Math.max(width, box.w, Math.min(maxWidth, grid.naturalWidth(node, 16)))
    lastColumn = Math.max(lastColumn, node.depth)
    const open = !o.folded.has(node.id) && (o.mode === 'dynamic' || node.depth + 1 < o.level || o.expanded.has(node.id))
    if (open && node.children.length) expanded.add(node.id)
    const children = open ? node.children.map(measure) : []
    const childrenHeight = children.reduce((sum, child, i) => sum + child.height + (i ? grid.gap : 0), 0)
    return { box, children, childrenHeight, height: Math.max(box.h, childrenHeight) }
  }

  function place(branch: Branch, top: number, parent?: Box) {
    const { box, children, height, childrenHeight } = branch
    grid.put(box, box.node.depth, top + height / 2, parent)
    box.w = width
    box.x = width / 2 + box.col * (width + link)
    let cursor = top + (height - childrenHeight) / 2
    for (const child of children) {
      place(child, cursor, box)
      cursor += child.height + grid.gap
    }
  }

  const tree = measure(root)
  place(tree, 0)
  const contentWidth = width + lastColumn * (width + link)
  const heightFit = (o.height - 2 * grid.margin) / tree.height
  // Let tall catalogs pan vertically instead of shrinking labels to fit every row.
  const zoom = o.fit ? Math.max(.65, Math.min(1, available / contentWidth, Math.max(.75, heightFit))) : o.zoom
  const focus = grid.boxes.find(b => b.node === o.focus) ?? tree.box
  function offset(viewport: number, size: number, anchor: number) {
    if (size <= viewport) return (viewport - size) / 2
    return Math.min(grid.margin, Math.max(viewport - grid.margin - size, viewport / 2 - anchor))
  }
  const dx = offset(o.width / zoom, contentWidth, focus.x)
  const dy = offset(o.height / zoom, tree.height, focus.y)
  for (const box of grid.boxes) {
    box.x += dx
    box.y += dy
  }
  return { boxes: grid.boxes, zoom, expanded }
}
