import { ancestry, type Topic } from '../tree.ts'
import type { Box, Grid, Options } from './geometry.ts'

export type Visibility = {
  root: Topic
  anchor: Topic
  bounded: boolean
  children: (node: Topic) => Topic[]
}

type Lane = { col: number, w: number, x: number }
const indent = 22
const count = (items: Box[]) => items.filter(b => !b.hidden).length
const bottomOf = (b: Box) => b.y + b.h / 2
const heightOf = (list: Box[], gap: number) => list.reduce((h, b) => h + b.h + gap, -gap)

export function flow(g: Grid, o: Options, view: Visibility) {
  const { root, anchor, bounded } = view
  const { gap, margin, put } = g
  const end = bounded ? o.height - margin : Infinity
  const trail = ancestry(anchor)
  const hit = o.hit ? ancestry(o.hit) : []
  const requests = new Set<Topic>(hit)
  const priority = new Set([...trail, ...hit])
  function children(n: Topic) {
    const list = view.children(n)
    const first = list.find(child => requests.has(child))
    if (!first || first === list[0] || !hit.includes(n) || !hit.includes(anchor) || trail.includes(first)) return list
    return [first,...list.filter(c => c !== first)]
  }
  const manual = (n: Topic) => !bounded || o.expanded.has(n.id)

  function fit(list: Topic[], width: number, room: number, current?: Topic): Box[] {
    if (!list.length || room < 30) return []
    const first = list[0]!
    const owner = first.parent
    const cache = new Map<Topic, Box>()
    function measure(n: Topic) {
      if (!cache.has(n)) cache.set(n, g.box(n, undefined, undefined, width))
      return cache.get(n)!
    }
    const capacity = Math.min(list.length, Math.floor((room + gap) / (30 + gap)))
    const target = current ?? list.find(n => priority.has(n))
    const index = target ? list.indexOf(target) : 0
    for (let count = capacity; count > 0; count--) {
      const start = Math.max(0, Math.min(list.length - count, index - Math.floor(count / 2)))
      const stop = start + count
      const items = list.slice(start, stop).map(measure)
      if (owner && start) items.unshift(g.box(owner, list.slice(0, start), '上方同级', width))
      if (owner && stop < list.length) items.push(g.box(owner, list.slice(stop), current ? '下方同级' : '其余下级', width))
      if (room === Infinity || (heightOf(items, gap) <= room && items.every(b => b.w <= width))) return items
    }
    return []
  }

  function place(items: Box[], lane: Lane, top: number, parent?: Box) {
    for (const b of items) {
      b.w = lane.w
      put(b, lane.col, top + b.h / 2, parent).x = lane.x
      top += b.h + gap
    }
  }

  function wrapPeers(list: Topic[], head: Box, top: number, left: Lane, right: Lane, original: Box[]) {
    const pivot = list.indexOf(anchor)
    if (pivot < 0 || list.length < 2) return
    const room = o.height - 2 * margin
    const total = heightOf(original, gap)
    const full = manual(head.node)
    let earliest = 0
    if (full) {
      let throughFocus = original[pivot]!.h
      for (let i = pivot - 1; i >= 0; i--) {
        const b = original[i]!
        throughFocus += gap + b.h
        if (throughFocus + Math.max(0, (head.h - b.h) / 2) > room || (manual(b.node) && children(b.node).length)) {
          earliest = i + 1
          break
        }
      }
    }
    if (!earliest && count(original) === list.length && total <= room) return
    const limit = full ? Math.max(room, (total + top - margin + head.h + 2 * gap) / 2) : room
    let best: { before: boolean, across: Box[], below: Box[], shown: number, height: number } | undefined
    for (const before of [false, true]) {
      if (!before && earliest) continue
      let cut = before ? list.length : 0
      let used = -gap
      while (before ? cut > 1 : cut < list.length - 1) {
        const index = before ? cut - 1 : cut
        const b = full ? original[index]! : g.box(list[index]!, undefined, undefined, right.w)
        used += b.h + gap
        if (used > limit) break
        cut += before ? -1 : 1
      }
      cut = before ? Math.max(earliest, Math.min(cut, pivot)) : Math.max(cut, pivot + 1)
      if (!cut || cut === list.length) continue
      const across = full ? (before ? original.slice(cut) : original.slice(0, cut))
        : fit(before ? list.slice(cut) : list.slice(0, cut), right.w, room, anchor)
      if (!across.length) continue
      const start = top + head.h + Math.max(0, (across[0]!.h - head.h) / 2) + 2 * gap
      const rest = before ? list.slice(0, cut) : list.slice(cut)
      const below = fit(rest, left.w, full ? Infinity : end - start, before ? rest.at(-1) : rest[0])
      if (!below.length) continue
      const shown = count(across) + count(below)
      const height = Math.max(margin + heightOf(across, gap), start + heightOf(below, gap))
      if (!best || shown > best.shown || (shown === best.shown && height < best.height)) {
        best = { before, across, below, shown, height }
      }
    }
    if (best && (full || best.shown > count(original))) return best
  }

  function tiles(kids: Topic[], parent: Box, lane: Lane, start: number, bottom: number) {
    if (!bounded || kids.length < 2 || kids.some(n => n.children.length)) return
    const boxes = kids.map(n => g.box(n, undefined, undefined, lane.w))
    const cell = Math.max(...boxes.map(b => b.w)) + gap
    const cols = Math.min(kids.length, Math.floor((lane.w-12)/cell))
    if (cols < 2) return
    const row = Math.max(...boxes.map(b => b.h)) + gap
    const top = Math.max(start, parent.y - (row-gap)/2) - 5
    const height = Math.ceil(boxes.length/cols) * row - gap + 10
    if (top + height > bottom || top < 0) return
    const left = lane.x - lane.w/2
    for (const [i,b] of boxes.entries()) {
      const y = top + 5 + (row-gap)/2 + Math.floor(i/cols)*row
      put(b, lane.col, y, parent).x = left + 6 + cell * (i%cols + 0.5)
      b.group = i ? false : {top, left, w: cell * cols + 12, h: height}
    }
    return top + height
  }

  function pack(labels: Box[], right: Lane | undefined, cursor: number, bottom: number, preferAcross: boolean) {
    const initialBottom = bottomOf(labels.at(-1)!)
    let reserved = heightOf(labels, gap) + gap
    let shift = 0
    for (const b of labels) {
      b.y += shift
      reserved -= b.h + gap
      const kids = b.hidden ? [] : children(b.node)
      if (!kids.length) continue
      const start = Math.max(cursor, b.y - b.h / 2)
      const top = bottomOf(b) + gap
      const space = manual(b.node) ? Infinity : bottom
      const inset = { col: b.col, x: b.x + indent / 2, w: b.w - indent }
      if (!bounded || manual(b.node)) {
        inset.w = Math.max(148, inset.w)
        inset.x = b.x - b.w/2 + indent + inset.w/2
      }
      const tiled = preferAcross && right ? tiles(kids, b, right, start, space) : undefined
      if (tiled !== undefined) {
        cursor = tiled + 2 * gap
        continue
      }
      const across = right ? fit(kids, right.w, space - start) : []
      const below = fit(kids, inset.w, space - reserved - top)
      const shorter = top + heightOf(below, gap) + reserved < start + heightOf(across, gap)
      if (below.length && (count(below) > count(across) || (!preferAcross && count(below) === count(across) && shorter))) {
        place(below, inset, top, b)
        const edge = pack(below, undefined, top, bottom - reserved, true)
        shift += edge + gap - top
        if (right && !bounded) cursor = Math.max(cursor, edge + gap)
      } else if (right && across.length) {
        place(across, right, start, b)
        cursor = pack(across, undefined, start, bottom, true) + 2 * gap
      }
    }
    return initialBottom + shift
  }

  const route = trail.slice()
  if (anchor === root) {
    const first = children(root)[0]
    if (first) route.push(first)
  }
  const tail = route.at(-1)!
  const open = children(tail)
  const slots = Math.max(1, g.cols - Number(!!open.length))
  const prefix: Topic[] = []
  while (!bounded && route.length > 1 && route.length > slots &&
         children(route[0]!).length === 1) prefix.push(route.shift()!)
  const path = bounded && anchor !== root ? route.slice(-Math.max(Math.min(2, g.cols), slots)) : route.slice(0, g.cols)
  const last = path.at(-1)!
  const lead = children(last)
  const extend = lead.length && path.length < g.cols
  const leaf = !tail.children.length && anchor !== root && (bounded || (path.length === 2 && last === tail))
  const split = path.length > 1 && (!leaf || path.length > 2)
  const others = split ? children(path[0]!).filter(n => n !== path[1]) : []
  const lists = path.map((n, i) => {
    if (!i || (split && i === 1)) return [n]
    const siblings = children(path[i-1]!)
    if (n === tail && leaf) return siblings
    return [n, ...siblings.filter(t => t !== n)]
  })
  if (extend) lists.push(lead)
  const links = lists.length - 1
  const rules = lists[links]!
  const nested = rules.some(n => children(n).length)
  const tileWidth = rules.reduce((width,n) => {
    const kids = children(n)
    if (!bounded || kids.length < 2 || kids.some(c => c.children.length)) return width
    return Math.max(width, 2 * (Math.max(...kids.map(c => g.naturalWidth(c, 14))) + gap) + 12)
  }, 0)
  const detail = nested && g.cols > lists.length
    ? Math.min(Math.max(360, Math.min(460, tileWidth)), Math.floor((g.area+g.link) / (lists.length+1) - g.link)) : 0

  const samples = lists.slice()
  if (prefix.length) samples[0] = [...prefix,...samples[0]!]
  if (others.length) {
    samples[0] = [...samples[0]!, ...others, ...others.flatMap(children)]
    samples[1] = [...samples[1]!, ...others.flatMap(children).flatMap(children)]
  }
  if (links && !nested) samples[links] = [...rules, ...lists[links-1]!.flatMap(children)]
  const area = g.area - (detail ? detail + g.link : 0)
  let remaining = area - links * g.link
  const widths = samples.map((nodes, i) => {
    const natural = nodes.reduce((w, n) => Math.max(w, g.naturalWidth(n, i === links || n === path[links-1] || n === o.focus ? 16 : 14)), 0)
    return Math.min(400, Math.max(148, natural + (!i && others.length ? indent : 0)))
  })
  const reserve = others.length && remaining * 0.36 >= 168
  if (reserve) {
    widths[links] = Math.min(widths[links]!, Math.floor(remaining * 0.36))
    remaining -= widths[links]!
  }
  const order = lists.map((_, i) => i).filter(i => i !== links || !reserve).sort((a,b) => widths[a]! - widths[b]!)
  order.forEach((idx, i) => {
    const w = Math.min(widths[idx]!, Math.floor(remaining / (order.length - i)))
    widths[idx] = w
    remaining -= w
  })

  const columns = lists.map((list, i) => {
    const parent = path[i-1]
    const room = parent && manual(parent) ? Infinity : end - margin
    const items = fit(list, widths[i]!, room, path[i])
    if (items.length) return items
    const required = path[i]
    if (required) return [g.box(required, undefined, undefined, widths[i])]
    return []
  })
  const link = links ? Math.min(28 + 2 * gap, g.link + remaining / links) : 0
  let left = margin + (remaining - (link - g.link) * links) / 2
  const lanes = widths.map((w, col) => {
    const lane = {w, col, x: left + w/2}
    left += w + link
    return lane
  })
  let from: Box | undefined
  let routeTop = margin
  for (const n of prefix) {
    const b = g.box(n, undefined, undefined, widths[0])
    place([b], lanes[0]!, routeTop, from)
    from = b
    routeTop = bottomOf(b) + gap
  }
  const head = columns[0]![0]!
  const wrap = leaf && path.length === 2 && links === 1
    ? wrapPeers(rules, head, routeTop, lanes[0]!, lanes[1]!, columns[1]!) : undefined
  if (wrap) columns[1] = wrap.across
  const row = Math.max(...columns.map(items => items[0]?.h ?? 0))
  function placePeers(peers: Box[]) {
    const lane = lanes[0]!
    place(peers, lane, bottomOf(head) + 2 * gap, head)
    if (peers.length > 1) for (const peer of peers) peer.rail = lane.x - lane.w/2 - Math.min(10, margin-2)
  }
  for (const [i, items] of columns.entries()) {
    if (!items.length) break
    const offset = Math.min((row - items[0]!.h) / 2, Math.max(0, end - margin - heightOf(items, gap)))
    place(items, lanes[i]!, (i ? margin : routeTop) + offset, from)
    from = items.find(b => b.node === path[i] && !b.hidden)
    if (wrap && i === (wrap.before ? 0 : 1)) placePeers(wrap.below)
  }
  if (wrap) columns[0]!.push(...wrap.below)
  const extra = detail ? { col: links+1, x: left-link+g.link+detail/2, w: detail } : undefined
  let cursor = margin
  for (let i = links; i >= 0; i--) {
    const items = columns[i]!
    if (!items.length) continue
    const branch = i === links ? items : items.filter(b => b.node !== path[i] || b.hidden)
    const right = i === links ? extra : lanes[i+1]
    const edge = branch.length ? pack(branch, right, cursor, end, i === links) : bottomOf(items[0]!)
    cursor = edge + 2 * gap
  }
  if (others.length) {
    const top = bottomOf(head) + 2 * gap
    const lane = lanes[0]!
    const bottom = manual(head.node) ? Infinity : end
    const peers = fit(others, lane.w, bottom - top)
    placePeers(peers)
    let reserved = heightOf(peers, gap) + gap
    let shift = 0
    let beside = top
    for (const b of peers) {
      b.y += shift
      reserved -= b.h + gap
      if (b.hidden) continue
      const y = bottomOf(b) + gap
      const w = bounded && !manual(b.node) ? b.w - indent : Math.max(148, b.w - indent)
      const kids = children(b.node)
      const items = fit(kids, w, manual(b.node) ? Infinity : bottom - y - reserved)
      const right = links > 1 ? lanes[1] : undefined
      if (right && count(items) < kids.length) {
        const start = Math.max(beside, b.y-b.h/2, bottomOf(columns[1]![0]!) + gap)
        const across = fit(kids, right.w, bottom - start)
        if (count(across) > count(items)) {
          place(across, right, start, b)
          beside = pack(across, undefined, start, bottom, true) + 2*gap
          continue
        }
      }
      if (!items.length) continue
      place(items, {col: b.col, w, x: b.x-b.w/2+indent+w/2}, y, b)
      const offset = g.boxes.length
      const edge = pack(items, right, Math.max(y, beside), bottom - reserved, false)
      for (let i = offset; i < g.boxes.length; i++) {
        const box = g.boxes[i]!
        if (box.col === right?.col) beside = Math.max(beside, bottomOf(box) + 2*gap)
      }
      shift += edge + gap - y
    }
  }
  const extents = new Map<number, number>()
  for (const b of g.boxes) extents.set(b.col, Math.max(extents.get(b.col) ?? 0, b.x + b.w/2))
  let dx = 0
  if (extra) lanes.push(extra)
  for (const lane of lanes) {
    const edge = extents.get(lane.col-1)
    if (edge) dx += Math.max(0, edge + g.link - (lane.x-lane.w/2))
    if (!dx) continue
    for (const b of g.boxes) if (b.col === lane.col) b.x += dx
  }
  return g.boxes
}
