import { focusLayout } from './focus.ts'
import { geometry, levelLayout, translate, type Options } from './geometry.ts'
import type { Topic } from '../tree.ts'

type CatalogOptions = Options & { mode: 'dynamic' | 'level', level: number, zoom: number, fit: boolean }

export function catalogLayout(o: CatalogOptions, root: Topic) {
  const scale = Math.max(.75, Math.min(1, o.width / 375, o.height / 240))
  const space = { ...o, width: Math.max(320, o.width / scale), height: o.height / scale }
  const boxes = o.mode === 'dynamic' ? focusLayout(space) : levelLayout(space, root, o.level)
  const expanded = new Set<string>()
  const visible = new Set(boxes.filter(b => !b.hidden).map(b => b.key))
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const b of boxes) {
    left = Math.min(left, b.x - b.w / 2)
    top = Math.min(top, b.y - b.h / 2)
    right = Math.max(right, b.x + b.w / 2)
    bottom = Math.max(bottom, b.y + b.h / 2)
    if (b.group) {
      left = Math.min(left, b.group.left)
      top = Math.min(top, b.group.top)
      right = Math.max(right, b.group.left + b.group.w)
      bottom = Math.max(bottom, b.group.top + b.group.h)
    }
    if (!b.hidden && b.node.children.length && b.node.children.every(c => visible.has(c.id))) expanded.add(b.key)
  }
  const { margin } = geometry(space)
  const widthFit = o.width / (right - left + 2 * margin)
  const heightFit = o.height / (bottom - top + 2 * margin)
  const zoom = o.fit ? Math.max(.65, Math.min(1, widthFit, Math.max(.75, heightFit))) : o.zoom
  const focus = boxes.find(b => b.node === o.focus && !b.hidden) ?? boxes[0]!
  const width = o.width / zoom, height = o.height / zoom
  const dx = right - left + 2 * margin <= width ? (width - right - left) / 2
    : Math.min(margin - left, Math.max(width - margin - right, width / 2 - focus.x))
  const dy = Math.min(margin - top, Math.max(height - margin - bottom, height / 2 - focus.y))
  translate(boxes, dx, dy)
  return { boxes, zoom, expanded }
}
