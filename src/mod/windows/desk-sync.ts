import { item, root, uuid, type Board } from '../../core/board/desk-data.ts'
import { defaultView, modes, panes, receives, sends, separate, tabs, type State, type WindowView } from './window-layout.ts'

import { connections, hasBuiltinIndex, linkedMaps } from '../../core/project/v2-project.ts'

import { isExample, localEntry } from '../../core/board/workspace.ts'
import { remote } from '../../core/board/remote.ts'

const params = new URLSearchParams(location.search)
const slot = params.get('slot') || 'main'
const last = 'mindmap.desk.active'
export function boardId() {
  const requested = params.get('board') || params.get('m')
  const previous = localStorage.getItem(last)
  return remote ? requested || previous || 'home' : localEntry(requested,previous)
}
export function windowState(board: Board, receive: (id: string,file?:string) => void, refresh: () => void, apply: (s:WindowView)=>void) {
  const prefix = (id:string) => 'mindmap.desk.view.' + encodeURIComponent(id) + '.'
  const key = prefix(board.id)
  const channel = new BroadcastChannel(linkedMaps.includes(board.id)?'mindmap.v2.design':key)
  const firstTab = hasBuiltinIndex(board) ? 'evidence' : 'review'
  const state: State = JSON.parse(localStorage.getItem(key + slot) || 'null') ?? {
    selected: params.get('node') || (board.id === 'agreement' ? 'publish' : board.id === 'conflict' ? 'guard' : root(board).id),
    tab: params.get('tab') || firstTab, mode: '跟随', pane: params.get('pane') || 'full',
    view: { ...defaultView(), zoom: innerWidth < 460 ? .9 : 1 }
  }
  state.board = board.id
  {
    const view = params.get('view')
    if (view==='studio' || (!view && !params.has('m') && !params.has('slot') && !params.has('pane') && (params.has('board') || !('sourceWidth' in state.view)))) {
      state.surface = 'studio'
      state.pane = 'full'
      state.tab = params.get('tab') || 'review'
    } else if (view==='files' || view==='needs') {
      state.surface = hasBuiltinIndex(board) ? view : 'studio'
      state.pane = 'full'
      state.tab = params.get('tab') || firstTab
    } else if (view==='map' || view==='tree' || params.has('m')) state.surface = 'map'
    else if (!state.surface) {
      state.surface = state.pane==='graph' ? 'map' : 'studio'
      if (state.pane==='full') state.tab = params.get('tab') || 'review'
    }
    if (state.surface==='studio' && view!=='questions') state.question=''
    if (params.has('node')) state.folder = state.file = undefined
  }
  state.view = {...defaultView(),...state.view}
  function resolve(id: string) {
    if (item(board,id)) return id
    if (board.snapshot?.omitted?.includes(id)) return board.items.find(n => n.id.startsWith(id + '/'))?.id ?? root(board).id
  }
  state.selected = resolve(state.selected) ?? root(board).id
  const entry = resolve(params.get('node') ?? '')
  if (entry && item(board,entry)) {
    state.question = ''
    state.selected = entry
    state.tab = params.get('tab') || (state.surface==='studio' ? 'review' : firstTab)
    state.view.x = state.view.y = 0
    if (!params.has('slot')) state.pane = 'full'
    const url = new URL(location.href)
    if (state.surface==='studio' && params.has('file')) state.file=params.get('file')!
    url.searchParams.delete('file')
    url.searchParams.delete('node')
    url.searchParams.delete('tab')
    url.searchParams.delete('report')
    history.replaceState(null, '', url)
  }
  if (!params.has('slot') && (params.has('m') || params.has('view'))) {
    if (params.get('view')==='tree' || (params.has('m') && !params.has('tab'))) {
      state.pane = 'graph'
      state.question = ''
    }
    const url = new URL(location.href)
    url.searchParams.set('board',board.id)
    url.searchParams.delete('m')
    url.searchParams.delete('view')
    history.replaceState(null,'',url)
  }
  if (!Object.hasOwn(tabs,state.tab)) state.tab = firstTab
  if (!Object.hasOwn(panes,state.pane)) state.pane = 'full'
  if (!modes.includes(state.mode)) state.mode = '跟随'
  if (slot === 'main' && (remote || !isExample(board.id))) localStorage.setItem(last, board.id)
  function save() {
    localStorage.setItem(key + slot, JSON.stringify(state))
  }
  const groupKey = 'mindmap.desk.layout.'+encodeURIComponent(board.id)+'.'
  const session = uuid()
  const peers = new Map<string,WindowView>()
  const capture = ():WindowView => ({ ...structuredClone(state), width:outerWidth, height:outerHeight, left:screenX, top:screenY })
  function launch(view:WindowView, restore = true) {
    const query = new URLSearchParams({board:view.board ?? board.id,slot:uuid()})
    const size = 'popup,width='+view.width+',height='+view.height
    const child = window.open('about:blank','_blank',size+(restore?',left='+view.left+',top='+view.top:''))
    if (!child) return false
    try {
      child.opener = null
      localStorage.setItem(prefix(view.board ?? board.id)+query.get('slot'),JSON.stringify(view))
      child.location.replace('./desk.html?'+query)
      return true
    } catch (e) { child.close(); throw e }
  }
  function switchTo(view:State) {
    const target = view.board ?? board.id
    const next = uuid()
    localStorage.setItem(prefix(target)+next,JSON.stringify(view))
    location.assign('./desk.html?'+new URLSearchParams({board:target,slot:next}))
  }
  function split(pane:string, tab=state.tab) {
    return launch(separate(state,pane,tab),false)
  }
  function snapshots(prefix:string) {
    return Object.keys(localStorage).filter(k=>k.startsWith(prefix) && k!==key+slot)
      .map(k=>JSON.parse(localStorage.getItem(k)!))
  }
  const announce = () => channel.postMessage({session, view:capture()})
  const windows = () => [...peers.values()]
  function restore(views:WindowView[]) {
    const active = [...peers]
    return views.filter(view=>{
      const i = active.findIndex(([,v])=>v.board===(view.board ?? board.id) && v.pane===view.pane && v.tab===view.tab && (v.pane==='inspector' || v.surface===view.surface) && !!v.question===!!view.question)
      if (i<0) return !launch(view)
      const [target] = active.splice(i,1)[0]!
      channel.postMessage({target,restore:view})
      return false
    })
  }
  let onCount = (_count:number) => {}
  function scan(update:(count:number)=>void) {
    peers.clear()
    onCount = update
    update(1)
    channel.postMessage({ping:true})
  }
  function remember() {
    localStorage.setItem(groupKey+state.selected,JSON.stringify([capture(),...peers.values()]))
  }
  channel.onmessage = async ({data}) => {
    if (data.ping) announce()
    if (data.session) {
      if (data.view) peers.set(data.session,data.view)
      else peers.delete(data.session)
      onCount(peers.size+1)
    }
    if (data.target===session && data.restore) apply(data.restore)
    if (data.revision !== undefined && data.board===board.id) await refresh()
    if (!data.id || !receives(state.mode)) return
    const ids = data.board===board.id ? [data.id] : connections(data.board,data.id)
      .filter(d=>d.board===board.id).map(d=>d.selected)
    // A node selection can clear a previous file. Revision notices have no selection payload for files.
    const syncFile = data.board===board.id && (state.surface==='files' || state.surface==='studio') && 'file' in data
    if (ids.length && (state.question || !ids.includes(state.selected) || (syncFile && data.file!==state.file))) {
      receive(ids[0]!,syncFile ? data.file : undefined)
    }
  }
  window.addEventListener('focus', refresh)
  window.addEventListener('pagehide',()=>channel.postMessage({session}))
  window.addEventListener('pageshow',announce)
  window.addEventListener('resize',announce)
  channel.postMessage({ping:true})
  return { state, windows, restore, switchTo, split, launch, scan, remember,
    groups:()=>snapshots(groupKey) as WindowView[][], previous:()=>snapshots(key) as State[],
    save:()=>{ save(); announce() },
    publish:(revision:number)=>channel.postMessage({board:board.id,revision,id:sends(state.mode)?state.selected:undefined}),
    send:()=>{ if (sends(state.mode)) channel.postMessage({board:board.id,id:state.selected,file:state.surface==='files' || state.surface==='studio'?state.file:undefined}) } }
}
