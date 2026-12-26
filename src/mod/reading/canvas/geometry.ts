import { ancestry, type Topic } from '../tree.ts'

import { flow, type Visibility } from './context.ts'

export type Box = {
  key: string
  node: Topic
  hidden?: Topic[]
  lines: string[]
  w: number
  h: number
  x: number
  y: number
  from?: Box
  hot: boolean
  related?: boolean
  group?: { w: number, h: number, top: number, left: number } | false
  rail?: number
  col: number
}

export type Options = {
  focus: Topic
  hit?: Topic
  related?: Topic
  width: number
  height: number
  spacing: number
  measure: (value: string, font: number) => number
  expanded: Set<string>
  folded: Set<string>
}

function balance(text: string, limit: number, measure: (value: string) => number) {
  const cuts = new Array<number>(text.length)
  const cost = new Array<number>(text.length + 1).fill(Infinity)
  cost[text.length] = 0
  for (let i = text.length - 1; i >= 0; i--) {
    for (let j = i + 1; j <= text.length; j++) {
      const width = measure(text.slice(i, j))
      if (width > limit && j > i + 1) break
      const left = text[j - 1]!
      const right = text[j] ?? ''
      const bad = /[，、。？！）》」·]/.test(right) || /[（《「]/.test(left) ||
        (/[a-z0-9]/i.test(left) && /[a-z0-9]/i.test(right))
      const penalty = bad ? 6 : /[，。？！]/.test(left) || left === ' ' ? 0 : 0.14
      const score = cost[j]! + 2 + ((limit - width) / limit) ** 2 + penalty
      if (score < cost[i]!) {
        cost[i] = score
        cuts[i] = j
      }
    }
  }
  const lines: string[] = []
  for (let i = 0; i < text.length; i = cuts[i]!) lines.push(text.slice(i, cuts[i]))
  return lines
}

export function geometry(o: Options) {
  const boxes: Box[] = []
  const gap = o.spacing
  const margin = o.width < 440 ? 9 : 10 + gap
  const area = o.width - 2 * margin
  const link = o.width < 440 ? 20 : Math.max(21, gap * 3)
  const cols = Math.max(area >= 284 ? 2 : 1, Math.floor((area + link) / (169 + link)))
  const column = (area + link) / cols
  const limit = Math.max(128, column - link)
  const measured = new Map<Topic, Box>()
  const insetFor = (node: Topic) => 28 + (node.children.length ? 32 : 0)
  const naturalWidth = (node: Topic, font: number) => Math.ceil(Math.max(...node.name.split(/\r\n?|\n/).map(line => o.measure(line, font)))) + insetFor(node)
  function box(node: Topic, hidden?: Topic[], label = '其余', width = limit): Box {
    const cached = measured.get(node)
    if (cached && !hidden && width === limit) return { ...cached }
    const selected = !hidden && node === o.focus
    const hot = node === o.hit && !hidden
    const text = hidden ? label + ' ' + hidden.length + ' 项' : node.name
    const font = selected ? 16 : 14
    const inset = hidden ? 42 : insetFor(node) + (hot ? 18 : 0)
    const max = Math.max(width - inset, font * 4 + 1)
    const lines = text.split(/\r\n?|\n/).flatMap(line => o.measure(line, font) > max
      ? balance(line, max, s => o.measure(s, font)) : [line])
    const w = Math.ceil(Math.max(...lines.map(s => o.measure(s, font)))) + inset
    const h = Math.ceil((hidden ? 7 : selected ? 20 : 12) + (selected ? 23 : 20) * lines.length + gap * 0.55)
    const key = hidden ? node.id + '/' + label + '/' + hidden[0]!.id : node.id
    const result = { node, hidden, lines, key, w, h, x: 0, y: 0, hot, col: 0 }
    if (!hidden && width === limit) measured.set(node, { ...result })
    return result
  }

  function put(b: Box, col: number, y: number, from?: Box) {
    b.col = col
    b.y = y
    b.from = from
    boxes.push(b)
    return b
  }
  return { boxes, gap, margin, area, cols, link, naturalWidth, box, put }
}

export type Grid = ReturnType<typeof geometry>

// All readers supply visibility and measurement only. One flow determines
// the positions, including the shared slots of a comparison.
export function arrangeColumns(o: Options, visibility: Visibility, grid = geometry(o)) {
  return flow(grid, o, visibility)
}

export function levelLayout(o: Options, root: Topic, level: number) {
  const open = (n: Topic) => o.expanded.has(n.id) || (n.depth + 1 < level && !o.folded.has(n.id))
  const anchor = ancestry(o.focus).find(n => !open(n)) ?? o.focus
  const boxes = arrangeColumns(o, {
    root, anchor, bounded: false, children: n => open(n) ? n.children : []
  })
  // Panning a fully expanded tree is independent of node placement.
  const selected = boxes.find(b => b.node === o.focus)
  if (selected && o.focus !== root) {
    const dx = o.width / 2 - selected.x
    const dy = Math.min(0, o.height / 2 - selected.y)
    for (const b of boxes) {
      b.x += dx
      b.y += dy
      if (b.rail !== undefined) b.rail += dx
      if (b.group) { b.group.left += dx; b.group.top += dy }
    }
  }
  return boxes
}

export function pairedLayout(o: Options, before: Map<string, Topic>, after: Map<string, Topic>, target: string) {
  const union = after.has(target) ? after : before
  const subject = union.get(target)!
  const path = ancestry(subject)
  const trail = ancestry(o.focus)
  const route = new Set([...path, ...trail])
  const changed = (n: Topic) => !before.has(n.id) || !after.has(n.id)
  const sides = [before, after]
  const grids = sides.map(index => geometry({ ...o, focus: index.get(trail.findLast(t => index.has(t.id))!.id)! }))
  const g = geometry(o)
  g.naturalWidth = (n, font) => Math.max(...sides.map((index, i) => {
    const node = index.get(n.id)
    return node ? grids[i]!.naturalWidth(node, font) : 0
  }))
  const labels = new WeakMap<Box, (Box | undefined)[]>()
  g.box = (n, _hidden, _label, width) => {
    const both = sides.map((index, i) => {
      const node = index.get(n.id)
      if (node) return grids[i]!.box(node, undefined, undefined, width)
    })
    const slot = { ...(both[1] ?? both[0]!), node: n }
    for (const b of both) if (b) {
      slot.w = Math.max(slot.w, b.w)
      slot.h = Math.max(slot.h, b.h)
    }
    labels.set(slot, both)
    return slot
  }
  const boxes = arrangeColumns(o, {
    root: path[0]!, anchor: subject, bounded: false,
    children(n) {
      const full = n === subject || n === subject.parent || o.expanded.has(n.id) ||
        changed(n) || n.children.some(changed)
      return n.children.filter(c => route.has(c) || (full && !o.folded.has(n.id)))
    }
  }, g)
  let height = 0, width = o.width
  for (const b of boxes) {
    height = Math.max(height, b.y + b.h / 2 + g.margin)
    width = Math.max(width, Math.ceil(b.x + b.w / 2 + g.margin))
    labels.get(b)!.forEach((box, i) => {
      if (!box) return
      box.w = b.w
      box.x = b.x
      box.rail = b.rail
      grids[i]!.put(box, b.col, b.y, b.from && labels.get(b.from)![i])
    })
  }
  return { height, width, sides: grids.map(grid => grid.boxes) }
}
