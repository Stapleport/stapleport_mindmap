import { keyOf } from '../../core/board/workspace.ts'
import { remote, request } from '../../core/board/remote.ts'
import { ancestry, title, type Book, type Topic } from './tree.ts'
import { visit } from '../../shared/ui/navigation.ts'
import { portalOutline, readerMap } from './library.ts'
import { pairedLayout, levelLayout, type Box } from './canvas/geometry.ts'
import { focusLayout } from './canvas/focus.ts'
import { catalogLayout } from './canvas/catalog-layout.ts'
import { canvas, decorate, highlightRelations, connector, interact, measure, paint, type View } from './canvas/paint.ts'
import { button, el, icon } from '../../shared/ui/ui.ts'
import { pick } from './canvas/picker.ts'
import { item, pending, type Board } from '../../core/board/desk-data.ts'
import type { View as Camera } from '../windows/window-layout.ts'

type State = View & {
  mode: 'dynamic' | 'level'
  level: number
  scenario: number
  spacing: number
  fit: boolean
  frozen?: [number, number]
  folded: Set<string>
}

type Exercise = {
  book: Book, start: string, initial: number
  scenarios: readonly (readonly [string,string,string])[]
  trace: (node:Topic) => void
}

type Workspace = {
  enter: (id: string) => void
  boards: () => Board[]
  visit?: (boardId: string, node: string) => void
  catalog?: () => boolean
  blocked?: () => boolean
}

export function graph(getBoard: () => Board, getId: () => string, getView: () => Camera, choose: (id: string) => void, save: () => void, demo?: Exercise, work?: Workspace) {
  const select = (id: string) => el<HTMLSelectElement>('#' + id)
  const btn = (id: string) => el<HTMLButtonElement>('#' + id)
  const guide = el<HTMLDialogElement>('#guide')
  const host = el('#reading')
  let cached = getBoard()
  let camera = getView()
  let catalog = !!work?.catalog?.()
  const minZoom = () => catalog ? .4 : .7
  const maxZoom = () => catalog ? 2 : 1.6
  let previews = new Map<string,{board:string,node:string,title:string}>()
  function load() {
    const outline = work && !catalog ? portalOutline(cached,work.boards()) : undefined
    previews = outline?.previews ?? new Map()
    const book = demo?.book ?? outline?.book ?? readerMap(cached)
    const depth = select('depth')
    depth.replaceChildren()
    const levels = book.entries.reduce((max,e)=>Math.max(max,e.node.depth+1),1)
    for (let i=1;i<=levels;i++) depth.add(new Option('第 '+i+' 层',String(i)))
    el('#question').hidden = !demo
    el('#meta').textContent = (demo?'只读演练 · ':'')+'共 '+(book.index.size-previews.size)+' 个节点'+(previews.size?' · 子图预览 '+previews.size+' 项':'')
    return book
  }
  let book = load()
  function initial(): State {
    return {focus:getId(),zoom:camera.zoom,x:camera.x,y:camera.y,mode:camera.local?'dynamic':'level',
      level:camera.level ?? 3,scenario:demo?.initial ?? 0,fit:catalog && camera.zoom===1,
      spacing:camera.spacing ?? 10,frozen:camera.frozen,expanded:new Set(camera.open),folded:new Set(camera.closed)}
  }
  let state = initial()
  const history: State[] = []
  const future: State[] = []
  let pins = new Set<string>(camera.pins)
  let boxes: Box[] = []
  let openBranches = state.expanded
  let offset: [number, number] = [0, 0]
  let size = ''
  let frame = 0
  const current = () => book.index.get(state.focus)!
  const scene = () => demo!.scenarios[state.scenario]!
  const hit = () => !demo ? undefined : book.index.get(scene()[2])

  function render(animate = false) {
    paint(boxes, { ...state, expanded: openBranches, x: state.x + offset[0], y: state.y + offset[1] }, current(), hit(), pins, animate)
    if (!demo) for (const frame of canvas.querySelectorAll<HTMLElement>('.topic:not(.more)')) {
      const n = item(cached,frame.dataset.key!)
      const preview=previews.get(frame.dataset.key!)
      if (preview) {
        frame.classList.add('from-map')
        frame.querySelector<HTMLElement>('.label')!.title='打开关联 · '+preview.title
      }
      if (n?.links?.length && work) {
        frame.dataset.portal=n.links[0]!.kind
        const jump=document.createElement('button')
        jump.className='jump-map'
        jump.textContent='↗'
        jump.title='打开关联图 · '+n.label
        jump.onclick=e=>{e.stopPropagation();if (!work.blocked?.()) work.enter(n.id)}
        frame.append(jump)
      }
      if (n && (pending(n) || n.state)) frame.dataset.decision = pending(n) ? '待审' : n.state
      else delete frame.dataset.decision
    }
  }

  function layout(animate = false) {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    size = width + '/' + height
    const [w, h] = state.frozen ?? [width, height]
    const related = book.index.get(current().links?.[0]?.id ?? '')
    const opts = { ...state, focus: current(), hit: hit(), related, measure, width: w / state.zoom, height: h / state.zoom }
    offset = [(width - w) / 2, (height - h) / 2]
    openBranches = state.expanded
    if (catalog) {
      const view = catalogLayout({ ...opts, width: w, height: h }, book.root)
      boxes = view.boxes
      state.zoom = view.zoom
      if (state.mode === 'dynamic') openBranches = view.expanded
      zoomControls()
    } else boxes = state.mode === 'dynamic' ? focusLayout(opts) : levelLayout(opts, book.root, state.level)
    render(animate)
  }

  function controls() {
    const node = current()
    demo?.trace(node)
    btn('back').disabled = !history.length
    btn('forward').disabled = !future.length
    const trail = el('#trail')
    trail.replaceChildren(...ancestry(node).map(t => button(title(t), () => go(t))))
    trail.scrollLeft = trail.scrollWidth
    btn('related').hidden = !node.links?.length
    if (node.links?.length) {
      const names = node.links.map(link=>book.index.get(link.id)!.name)
      el('#related span').textContent = '关联 · ' + (names.length>1 ? names.length+' 项' : names[0])
      btn('related').title = '查看关联 · ' + names.join('、')
    }
    btn('pin').setAttribute('aria-pressed', String(pins.has(node.id)))
    const shelf = el('#shelf')
    shelf.hidden = !pins.size
    shelf.replaceChildren()
    for (const id of pins) {
      const item = book.index.get(id)!
      const chip = document.createElement('div')
      const link = button(title(item), () => go(item))
      link.title = ancestry(item).map(title).join(' / ')
      const drop = button('×', () => togglePin(id))
      drop.title = '取消固定'
      chip.append(link, drop)
      shelf.append(chip)
    }
    for (const id of ['dynamic', 'level']) {
      btn(id).classList.toggle('on', state.mode === id)
      btn(id).setAttribute('aria-pressed', String(state.mode === id))
    }
    el('#depthPick').hidden = state.mode !== 'level'
    select('depth').value = String(state.level)
    select('density').value = String(state.spacing)
    btn('freeze').hidden = state.mode !== 'dynamic'
    btn('freeze').setAttribute('aria-label', state.frozen ? '恢复窗口自适应' : '暂停窗口自适应')
    btn('freeze').title = state.frozen ? '恢复窗口自适应' : '暂停窗口自适应'
    btn('freeze').innerHTML = icon(state.frozen ? 'play' : 'pause') + '<span>' + (state.frozen ? '已暂停' : '自动排布') + '</span>'
    btn('freeze').setAttribute('aria-pressed', String(!!state.frozen))
    if (demo) {
      select('scenario').selectedIndex = state.scenario
      el('#result span').textContent = scene()[1]
      el('#result i').innerHTML = icon(state.scenario ? 'warn' : 'check')
      btn('result').classList.toggle('warn', !!state.scenario)
    }
    zoomControls()
  }

  function zoomControls() {
    btn('zoom').textContent = Math.round(state.zoom * 100) + '%'
    btn('zoom').title = catalog ? '恢复自动缩放' : '恢复 100%'
    btn('in').disabled = state.zoom >= maxZoom()
    btn('out').disabled = state.zoom <= minZoom()
  }

  function persist() {
    Object.assign(camera,{zoom:state.zoom,x:state.x,y:state.y,local:state.mode==='dynamic',
      open:[...state.expanded],closed:[...state.folded],pins:[...pins],level:state.level,spacing:state.spacing,frozen:state.frozen})
    save()
  }
  function update(animate = false) {
    if (state.focus!==getId() || !host.hidden) return choose(state.focus)
    controls()
    layout(animate)
    persist()
  }

  function refresh(animate:boolean) {
    const nextBoard = getBoard(), nextCamera = getView()
    const nextCatalog = !!work?.catalog?.()
    if (cached!==nextBoard || catalog!==nextCatalog || camera!==nextCamera) {
      cached = nextBoard
      catalog = nextCatalog
      book = load()
      for (const stack of [history,future]) {
        for (let i=stack.length-1;i>=0;i--) if (!book.index.has(stack[i]!.focus)) stack.splice(i,1)
      }
    }
    if (camera!==nextCamera) {
      cancelAnimationFrame(frame)
      size = ''
      boxes = []
      animate = false
      camera = nextCamera
      state = initial()
      pins = new Set(camera.pins)
      history.length = future.length = 0
    }
    for (const id of pins) if (!book.index.has(id)) pins.delete(id)
    if (getId()!==state.focus) {
      if (book.index.has(state.focus)) remember()
      state.focus = getId()
      resetPan()
    }
    state.level = Math.min(state.level,select('depth').length)
    reveal(current())
    controls()
    layout(animate)
    persist()
  }

  function remember() {
    history.push(structuredClone(state))
    if (history.length > 100) history.shift()
    future.length = 0
  }

  function restore(from: State[], to: State[]) {
    if (!from.length) return
    to.push(state)
    state = from.pop()!
    update(true)
  }

  function resetPan() {
    state.x = state.y = 0
  }

  function go(t: Topic) {
    if (work?.blocked?.() || book.index.get(t.id) !== t) return
    const preview=previews.get(t.id)
    if (preview) return (work?.visit ?? visit)(preview.board,preview.node)
    if (state.focus !== t.id) remember()
    state.focus = t.id
    resetPan()
    reveal(t)
    if (demo) update(true)
    else choose(t.id)
  }
  function reveal(t:Topic) {
    if (state.mode === 'level' || catalog) {
      for (const n of ancestry(t).slice(0, -1)) {
        state.folded.delete(n.id)
        if (state.mode === 'level' && n.depth + 1 >= state.level) state.expanded.add(n.id)
      }
    }
  }

  function mode(value: State['mode']) {
    if (value === state.mode) return
    remember()
    state.mode = value
    state.expanded.clear()
    state.folded.clear()
    state.frozen = undefined
    state.level = Math.max(state.level, current().depth + 1)
    resetPan()
    reveal(current())
    update(true)
  }

  function toggle(t: Topic, force = false) {
    if (work?.blocked?.() || book.index.get(t.id) !== t) return
    const collapse = !force && (openBranches.has(t.id) || (state.mode === 'level' && t.depth + 1 < state.level && !state.folded.has(t.id)))
    remember()
    state.expanded.delete(t.id)
    state.folded.delete(t.id)
    if (collapse) state.folded.add(t.id)
    else state.expanded.add(t.id)
    if (state.mode === 'dynamic' || (collapse && ancestry(current()).includes(t))) {
      state.focus = t.id
    }
    resetPan()
    update(true)
  }

  function togglePin(id: string) {
    if (pins.has(id)) pins.delete(id)
    else pins.add(id)
    update()
  }

  function zoom(value?: number) {
    if (work?.blocked?.()) return
    const fit = catalog && value === undefined
    const next = Math.max(minZoom(), Math.min(maxZoom(), Math.round((value ?? 1) * 10) / 10))
    if (state.zoom === next && !fit) return
    state.fit = fit
    state.zoom = next
    resetPan()
    update()
  }

  function connect() {
    if (demo) {
      for (const [name] of demo.scenarios) select('scenario').add(new Option(name))
      select('scenario').onchange = () => {
        remember()
        state.scenario = select('scenario').selectedIndex
        for (const node of ancestry(hit()!)) state.folded.delete(node.id)
        resetPan()
        update(true)
      }
      btn('origin').onclick = () => go(book.index.get(demo.start)!)
      btn('result').onclick = () => go(hit()!)
    }
    select('depth').onchange = () => {
      remember()
      state.level = Number(select('depth').value)
      state.expanded.clear()
      state.folded.clear()
      state.focus = ancestry(current()).slice(0, state.level).at(-1)!.id
      resetPan()
      update()
    }
    select('density').onchange = () => { state.spacing = Number(select('density').value); resetPan(); update() }
    btn('back').onclick = () => restore(history, future)
    btn('forward').onclick = () => restore(future, history)
    btn('dynamic').onclick = () => mode('dynamic')
    btn('level').onclick = () => mode('level')
    btn('pin').onclick = () => togglePin(state.focus)
    btn('related').onclick = () => {
      const links = current().links
      if (!links?.length) return
      if (links.length>1) pick(book,go,links.map(link=>book.index.get(link.id)!))
      else go(book.index.get(links[0]!.id)!)
    }
    btn('find').onclick = () => {
      const board=cached
      pick(book, go, undefined, undefined, remote && work ? async q=>{
        const {hits,route,fallback}=await request<{hits:{node:string,base:number}[],route:string,fallback?:string}>('map.locate',{q,map:keyOf(board),mode:'auto'})
        if (board!==cached || hits.some(h=>h.base!==board.revision)) throw Error('工程版本已变化，请重新搜索')
        return {ids:hits.map(h=>h.node),route,fallback}
      } : undefined)
    }
    btn('help').onclick = () => guide.showModal()
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-close]')) b.onclick = () => b.closest('dialog')!.close()
    btn('freeze').onclick = () => {
      state.frozen = state.frozen ? undefined : [canvas.clientWidth, canvas.clientHeight]
      update()
    }
    btn('zoom').onclick = () => zoom()
    btn('out').onclick = () => zoom(state.zoom - 0.1)
    btn('in').onclick = () => zoom(state.zoom + 0.1)
    btn('center').onclick = () => {
      const b = boxes.find(t => t.node === current() && !t.hidden)
      if (!b) return
      state.x = canvas.clientWidth / 2 - offset[0] - b.x * state.zoom
      state.y = canvas.clientHeight / 2 - offset[1] - b.y * state.zoom
      render()
      persist()
    }
    btn('full').hidden = !document.fullscreenEnabled
    btn('full').onclick = async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }
    interact((b, expand) => {
      if (work?.blocked?.()) return
      if (b.hidden) pick(book, go, b.hidden, () => toggle(b.node, true))
      else if (expand) toggle(b.node)
      else go(b.node)
    }, (dx, dy) => {
      if (work?.blocked?.()) return
      state.x += dx
      state.y += dy
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { render(); persist() })
    }, direction => zoom(state.zoom + direction / 10))
    new ResizeObserver(() => {
      if (size !== canvas.clientWidth + '/' + canvas.clientHeight) layout()
    }).observe(canvas)
    document.onkeydown = e => {
      if (work?.blocked?.() || document.body.classList.contains('preconfirming') || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return
      if (!host.hidden && e.key !== '/') return
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,[contenteditable]')) return
      if (e.target instanceof HTMLSelectElement && e.key.startsWith('Arrow')) return
      const n = current()
      const actions: Record<string, string> = { '/': 'find', Backspace: 'back', p: 'pin', f: 'center', '+': 'in', '=': 'in', '-': 'out', '0': 'zoom' }
      const id = actions[e.key]
      if (id) { e.preventDefault(); btn(id).click(); return }
      const next = { ArrowLeft: n.parent, ArrowRight: n.children[0], ArrowUp: n.parent?.children[n.order - 1], ArrowDown: n.parent?.children[n.order + 1] }[e.key]
      if (next) { e.preventDefault(); go(next) }
    }
  }

  connect()
  return {render:()=>refresh(false),locate:()=>refresh(true)}
}

export function comparisonCanvas(board: Board, draft: Board, target: string) {
  const before = readerMap(board).index, after = readerMap(draft).index
  const union = after.has(target) ? after : before
  const expanded = new Set<string>(), folded = new Set<string>()
  const pins = new Set<string>()
  return (spaces: HTMLElement[], id: string, width: number, choose: (id: string) => void) => {
    const focus = union.get(id)!
    const height = spaces[0]!.parentElement!.clientHeight / (Number(spaces[0]!.style.zoom) || 1)
    const layout = pairedLayout({focus, width, height, spacing: 7, measure, expanded, folded}, before, after, target)
    spaces.forEach((space, i) => {
      const left = !i
      const index = left ? before : after
      const other = left ? after : before
      const current = index.get(ancestry(focus).findLast(n => index.has(n.id))!.id)!
      const boxes = layout.sides[i]!
      const visible = new Set(boxes.map(b => b.key))
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
      svg.setAttribute('aria-hidden','true')
      svg.innerHTML = boxes.filter(b => b.from).map(b => connector(b,current,undefined)).join('')
      space.style.height = layout.height+'px'
      space.style.width = layout.width+'px'
      space.replaceChildren(svg)
      for (const b of boxes) {
        const open = b.node.children.every(c => visible.has(c.id))
        const frame = decorate(b,current,undefined,pins,open)
        frame.classList.add('compare-node')
        frame.dataset.node = b.key
        const twin = other.get(b.key)
        if (twin?.name !== b.node.name) {
          frame.dataset.diff = left ? 'remove' : twin ? 'change' : 'add'
          frame.classList.remove('active')
        }
        if (current === b.node) frame.classList.add('pointed')
        frame.querySelector<HTMLButtonElement>('.label')!.onclick = () => choose(b.key)
        const count = frame.querySelector<HTMLButtonElement>('.count')
        if (count) {
          count.onclick = () => {
            if (open) { expanded.delete(b.key); folded.add(b.key) }
            else { folded.delete(b.key); expanded.add(b.key) }
            choose(b.key)
          }
        }
        space.append(frame)
      }
      highlightRelations(space,svg,boxes)
    })
  }
}
