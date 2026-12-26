import { el, icon } from '../../../shared/ui/ui.ts'
import { ancestry, title, type Topic } from '../tree.ts'
import type { Box } from './geometry.ts'

export const canvas = el('main')
const plane = el('#plane')
const nodes = el('#nodes')
const edges = document.querySelector<SVGSVGElement>('#edges')!
const ruler = document.createElement('canvas').getContext('2d')!
const family = getComputedStyle(canvas).fontFamily
const labels = new Map<string, number>()
export function measure(text: string, font: number) {
  const key = font + text
  if (!labels.has(key)) {
    ruler.font = '600 ' + font + 'px ' + family
    labels.set(key, ruler.measureText(text).width)
  }
  return labels.get(key)!
}

export function decorate(b: Box, focus: Topic, hit: Topic | undefined, pins: Set<string>, open: boolean) {
  const n = b.node
  const path = ancestry(focus)
  const active = focus === n && !b.hidden
  const route = !b.hidden && path.includes(n)
  const critical = !b.hidden && hit && ancestry(hit).includes(n)
  const tone = b.hidden ? 'more' : b.related ? 'reference' : active ? 'active' : critical ? 'critical' :
    route ? 'ancestor' : n.parent === focus ? 'direct' : n.parent === focus.parent ? 'peer' : n.children.length ? 'module' : 'other'
  const frame = document.createElement('div')
  frame.className = 'topic ' + tone + (pins.has(n.id) && !b.hidden ? ' pinned' : '')
  frame.dataset.key = b.key
  const label = document.createElement('button')
  label.className = 'label'
  const lead = b.hidden ? icon('dot') : b.hot ? icon('aim') : ''
  label.innerHTML = lead
  const span = document.createElement('span')
  span.textContent = b.lines.join('\n')
  label.append(span)
  label.title = b.hidden ? b.hidden.map(title).join('、') : ancestry(n).map(title).join(' / ') + '  ·  ' + n.id
  if (!b.hidden && n.links?.length) label.title += '\n'+n.links.map(l=>l.why).join('\n')
  label.setAttribute('aria-label', b.hidden ? b.lines.join('') : title(n))
  if (active) label.setAttribute('aria-current', 'true')
  frame.append(label)
  if (!b.hidden && n.children.length) {
    const count = document.createElement('button')
    count.className = 'count'
    count.textContent = open ? '−' : String(n.children.length)
    count.title = (open ? '收起' : '展开') + ' ' + n.children.length + ' 个下级'
    count.setAttribute('aria-label', title(n) + ' · ' + count.title)
    count.setAttribute('aria-expanded', String(open))
    frame.append(count)
  }
  frame.style.width = b.w + 'px'
  frame.style.height = b.h + 'px'
  frame.style.left = b.x - b.w / 2 + 'px'
  frame.style.top = b.y - b.h / 2 + 'px'
  return frame
}

export function connector(b: Box, focus: Topic, hit: Topic | undefined) {
  const p = b.from!
  if (b.rail !== undefined) {
    return '<path class="branch" d="M' + (p.x-p.w/2) + ' ' + p.y + 'H' + b.rail + 'V' + b.y + 'H' + (b.x-b.w/2) + '"/>'
  }
  if (p.col === b.col && b.x > p.x && b.group === undefined) {
    const x = p.x - p.w / 2 + 9
    return '<path class="sub" d="M' + x + ' ' + p.y + 'V' + (b.y - 6) + 'q0 6 6 6H' + (b.x - b.w / 2) + '"/>'
  }
  if (p.x === b.x) return '<path class="branch" d="M' + p.x + ' ' + p.y + 'V' + b.y + '"/>'
  const x = p.x + p.w / 2
  if (b.group === false) return ''
  if (b.group) {
    const left = b.group.left
    return '<rect class="group" rx="12" x="' + left + '" y="' + b.group.top + '" width="' + b.group.w + '" height="' + b.group.h + '"/><path class="sub" d="M' + x + ' ' + p.y + 'H' + left + '"/>'
  }
  const end = b.x - b.w / 2
  if (b.related) return '<path class="reference" d="M' + x + ' ' + p.y + 'H' + end + '"/>'
  const m = x + (end - x) * 0.48
  const type = b.hidden ? 'sub' : ancestry(focus).includes(b.node) ? 'route' :
    hit && ancestry(hit).includes(b.node) ? 'match' :
    p.node === focus ? 'branch' : p.node === focus.parent ? 'sibling' : 'sub'
  const d = 'M' + x + ' ' + p.y + ' C' + m + ' ' + p.y + ' ' + m + ' ' + b.y + ' ' + end + ' ' + b.y
  return '<path class="' + type + '" d="' + d + '"/>'
}

export function highlightRelations(host:HTMLElement, svg:SVGSVGElement, boxes:Iterable<Box>) {
  const visible = new Map(Array.from(boxes).filter(b=>!b.hidden).map(b=>[b.key,b]))
  const linked = [...visible.values()].filter(b=>b.node.links?.length)
  if (!linked.length) return
  const frames = new Map([...host.querySelectorAll<HTMLElement>('.topic:not(.more)')].map(f=>[f.dataset.key!,f]))
  function reference(a:Box,b:Box) {
    if (Math.abs(a.x-b.x) > (a.w+b.w)/2) {
      const dir = Math.sign(b.x-a.x)
      const start = a.x+dir*a.w/2, end = b.x-dir*b.w/2, mid = (start+end)/2
      return 'M'+start+' '+a.y+' C'+mid+' '+a.y+' '+mid+' '+b.y+' '+end+' '+b.y
    }
    const dir = Math.sign(b.y-a.y)
    const start = a.y+dir*a.h/2, end = b.y-dir*b.h/2, mid = (start+end)/2
    return 'M'+a.x+' '+start+' C'+a.x+' '+mid+' '+b.x+' '+mid+' '+b.x+' '+end
  }
  function highlight(b?:Box) {
    svg.querySelectorAll('.relation-link').forEach(path=>path.remove())
    frames.forEach(f=>f.classList.remove('linked'))
    if (!b) return
    for (const link of b.node.links!) {
      const target = visible.get(link.id)
      if (!target) continue
      const line = document.createElementNS('http://www.w3.org/2000/svg','path')
      line.setAttribute('class','reference relation-link')
      line.setAttribute('d', reference(b, target))
      svg.append(line)
      frames.get(b.key)?.classList.add('linked')
      frames.get(target.key)?.classList.add('linked')
    }
  }
  for (const b of linked) {
    const frame = frames.get(b.key)!
    frame.onpointerenter = ()=>highlight(b)
    frame.addEventListener('focusin',()=>highlight(b))
    frame.onpointerleave = ()=>highlight()
    frame.addEventListener('focusout',()=>highlight())
  }
}

export type View = { zoom: number, x: number, y: number, focus: string, expanded: Set<string>, folded: Set<string>, mode: string, level: number }

let visible = new Map<string, Box>()
let previous = new Map<string, Box>()
export function paint(boxes: Box[], view: View, focus: Topic, hit: Topic | undefined, pins: Set<string>, animate: boolean) {
  const { x, y, zoom } = view
  const left = -x / zoom, top = -y / zoom
  const right = left + canvas.clientWidth / zoom, bottom = top + canvas.clientHeight / zoom
  plane.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')'
  const html = document.createDocumentFragment()
  const lines: string[] = []
  const motion = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
  const moving: [HTMLElement, number, number][] = []
  visible = new Map()
  let shown = 0
  for (const b of boxes) {
    const p = b.from
    if (p && Math.max(b.y, p.y) >= top && Math.min(b.y, p.y) <= bottom && Math.max(b.x, p.x) >= left && Math.min(b.x, p.x) <= right) {
      lines.push(connector(b, focus, hit))
    }
    if (b.x + b.w / 2 < left || b.x - b.w / 2 > right || b.y + b.h / 2 < top || b.y - b.h / 2 > bottom) continue
    if (!b.hidden && b.y - b.h / 2 >= top && b.y + b.h / 2 <= bottom && b.x - b.w / 2 >= left && b.x + b.w / 2 <= right) shown++
    const open = view.expanded.has(b.node.id) || (view.mode === 'level' && b.node.depth + 1 < view.level && !view.folded.has(b.node.id))
    const frame = decorate(b, focus, hit, pins, open)
    visible.set(b.key, b)
    html.append(frame)
    const old = previous.get(b.key)
    if (motion && old) moving.push([frame, old.x - b.x, old.y - b.y])
  }
  nodes.replaceChildren(html)
  edges.innerHTML = lines.join('')
  highlightRelations(nodes,edges,visible.values())
  if (motion) {
    edges.animate([{ opacity: 0.2 }, { opacity: 1 }], 220)
    for (const [frame, dx, dy] of moving) {
      frame.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }], { duration: 220, easing: 'ease-out' })
    }
  }
  previous = visible
  el('#stats').textContent = '同屏 ' + shown + ' 个节点'
}

export function interact(select: (b: Box, toggle: boolean) => void, drag: (dx: number, dy: number) => void, zoom: (direction: number) => void) {
  let point: { x: number, y: number, id: number } | null = null
  let moved = false
  canvas.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return
    moved = false
    point = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  canvas.onpointermove = e => {
    if (!point || point.id !== e.pointerId || !e.buttons) return
    const dx = e.clientX - point.x, dy = e.clientY - point.y
    if (!moved && Math.hypot(dx, dy) < 4) return
    if (!moved) canvas.setPointerCapture(e.pointerId)
    moved = true
    point.x = e.clientX
    point.y = e.clientY
    drag(dx, dy)
  }
  canvas.onpointerup = canvas.onpointercancel = () => { point = null }
  canvas.onclick = e => {
    if (moved && e.detail) return
    const button = (e.target as Element).closest('button')
    const key = button?.closest<HTMLElement>('.topic')?.dataset.key
    if (key && visible.has(key)) select(visible.get(key)!, button!.classList.contains('count'))
  }
  let wheel = 0
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    wheel += e.deltaY
    if (Math.abs(wheel) >= 35) {
      zoom(-Math.sign(wheel))
      wheel = 0
    }
  }, { passive: false })
}
