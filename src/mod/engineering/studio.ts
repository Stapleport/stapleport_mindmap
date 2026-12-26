import { remote } from '../../core/board/remote.ts'
import type { SourceHint } from '../../core/board/preconfirm.ts'
import files from 'virtual:v2-index'
import { item, pathOf, root, type Board, type Item } from '../../core/board/desk-data.ts'
import { navigationLabel, projectLinks, projectName, type ProjectContext, type FileLink } from '../../core/board/workspace.ts'
import { visit } from '../../shared/ui/navigation.ts'
import { anchor, projectDirectory, hasBuiltinIndex, directoryOf, directoryTarget, projectScope, relationsFor } from '../../core/project/v2-project.ts'
import { action, part, type Controls } from '../../shared/ui/controls.ts'
import { el } from '../../shared/ui/ui.ts'
import type { State } from '../windows/window-layout.ts'
import { changeBranches, filterTree, initialBranches, levelsOf, logicKey, logicTree, revealBranch, treeView, type Branches, type Entry } from './logic-tree.ts'

export type StudioActions = {
  pick:(id:string,file?:string)=>void, save:()=>void, inspect?:()=>void, note:()=>void, exception:()=>void
  visit?:(boardId:string,node?:string,file?:string)=>void, catalog?:()=>void
  missing?:ReadonlyMap<string,number>, loadMaps?:(keys:string[])=>void
}

const openFiles = new Set(['','src/','src/mod/'])
let openLogic:Branches & {board:string} | undefined
const parent = (p:string)=>p.slice(0,p.lastIndexOf('/')+1)
const fileName = (p:string)=>p.split('/').at(-1)!

function sourceTree(context:ProjectContext,purpose:Record<string,string>) {
  const rows = projectLinks(context)
  const indexed = context.boards.find(hasBuiltinIndex)
  const paths = new Map<string,string[]>()
  if (indexed) for (const f of files) paths.set(f.path,[f.layer,...f.symbols.map(s=>s.name)])
  for (const row of rows) {
    const terms = paths.get(row.file) ?? []
    if (!terms.includes(row.symbol)) terms.push(row.symbol)
    paths.set(row.file,terms)
  }
  const folders = new Map<string,Entry>()
  function folder(id:string):Entry {
    const old = folders.get(id)
    if (old) return old
    const name = root(context.top).label
    const entry:Entry = {id,label:id?fileName(id.slice(0,-1)):name,children:[],
      owner:indexed && directoryTarget(id),extra:indexed ? purpose[id] : undefined}
    folders.set(id,entry)
    if (id) folder(parent(id.slice(0,-1))).children!.push(entry)
    return entry
  }
  const source = folder('')
  for (const [id,terms] of paths) folder(parent(id)).children!.push({id,label:fileName(id),extra:terms.join(' · ')})
  for (const dir of folders.values()) dir.children!.sort((a,b)=>Number(!!b.children)-Number(!!a.children) || a.label.localeCompare(b.label))
  const trail = (file:string)=>[...folders.keys()].filter(dir=>file.startsWith(dir))
  function matches(file:string):FileLink[] {
    const links = rows.filter(x=>x.file===file)
    if (indexed) {
      const owner = file.endsWith('/') ? directoryTarget(file) : undefined
      const ids = owner ? [owner] : relationsFor(undefined,file).map(r=>r.id)
      for (const id of ids) {
        if (links.some(r=>r.board===indexed && r.node.id===id)) continue
        const node = item(indexed,id)
        if (node) links.push({board:indexed,node,file,symbol:'模块文件'})
      }
    }
    return links
  }
  function selection(board:Board,path:Item[]) {
    const n = path.at(-1)!
    const own = rows.filter(row=>row.board.id===board.id && !row.test)
    const owner = path.findLast(x=>own.some(row=>row.node.id===x.id))
    const direct = own.find(row=>row.node.id===owner?.id)
    const {group} = hasBuiltinIndex(board)?projectScope(path):{group:undefined}
    const active = direct?.file ?? (group ? directoryOf(group) : hasBuiltinIndex(board)?projectDirectory(n.id):'')
    const selected = new Set<Item>()
    const byParent = new Map<Board,Map<string,Item[]>>()
    function include(b:Board,start:Item) {
      if (selected.has(start)) return
      selected.add(start)
      let levels = byParent.get(b)
      if (!levels) {
        levels = levelsOf(b)
        byParent.set(b,levels)
      }
      for (const child of levels.get(start.id)??[]) include(b,child)
      for (const link of start.links??[]) if (link.kind==='child') {
        const dest = context.targets.get(link.map)
        if (!dest || !context.boards.includes(dest)) continue
        const target = item(dest,link.target)
        if (target) include(dest,target)
      }
    }
    include(board,n)
    const visible = rows.filter(r=>!r.test && selected.has(r.node))
    return {active,owner,visible:visible.length ? visible : own.filter(row=>row.node.id===owner?.id)}
  }
  return {source,paths,trail,matches,selection}
}

function treeButtons(selector:string) {
  const head = el(selector+' .tree-head')
  const collapse = head.querySelector<HTMLButtonElement>('[data-step="collapse"]') ?? head.querySelector('button')!
  const expand = head.querySelector<HTMLButtonElement>('[data-step="expand"]') ?? document.createElement('button')
  if (!expand.parentNode) collapse.before(expand)
  for (const [button,step,text,label] of [[expand,'expand','+','展开一层'],[collapse,'collapse','−','收起一层']] as const) {
    button.dataset.step = step
    button.type = 'button'
    button.textContent = text
    button.title = label
    button.setAttribute('aria-label',label)
    button.disabled = true
    button.onclick = null
  }
  return {expand,collapse}
}

function tree(selector:string,root:Entry,state:Branches,current:string,trail:string[],choose:(id:string)=>void,
    tools?:Pick<StudioActions,'missing'|'loadMaps'|'visit'>) {
  const host = el(selector)
  const list = el(selector+' .tree-list')
  const query = el<HTMLInputElement>(selector+' input')
  const file = selector==='#sourceTree'
  const buttons = treeButtons(selector)
  const expanded = state.branches
  let filtered:ReturnType<typeof filterTree>|undefined
  let marks:SourceHint[] = []
  let onlyMarked = false
  const filter = action('',()=>{
    onlyMarked = !onlyMarked
    filter.setAttribute('aria-pressed',String(onlyMarked))
    search(!onlyMarked)
  },'source-filter')
  if (file) {
    host.querySelector('.source-filter')?.remove()
    filter.hidden = true
    filter.title = '只看本次可能涉及的路径，再点显示全部'
    list.before(filter)
  }
  const changed = host.dataset.current!==current
  if (changed) {
    host.dataset.current = current
    query.value = ''
    revealBranch(state,trail)
  }
  const folder = (e:Entry)=>file && (e.id==='' || e.id.endsWith('/'))
  const relatedTo = (e:Entry)=>marks.filter(h=>folder(e) ? h.path.startsWith(e.id) : h.path===e.id)
  function search(reveal=false) {
    const q = query.value.trim().toLowerCase()
    filtered = q || onlyMarked ? filterTree(root,expanded,e=>
      (!onlyMarked || !!relatedTo(e).length) && (!q || [e.label,e.extra,e.note,file?e.id:''].some(t=>t?.toLowerCase().includes(q)))) : undefined
    draw(reveal)
  }
  function draw(reveal=false) {
    const scroll = list.scrollTop
    list.replaceChildren()
    const activeState = filtered ?? state
    const view = treeView(filtered?filtered.tree:root,activeState,tools?.missing)
    function change(step:'expand'|'collapse',id?:string) {
      const keys = changeBranches(view,activeState,step,id)
      if (keys.length) return tools?.loadMaps?.(keys)
      draw()
    }
    for (const step of ['expand','collapse'] as const) {
      buttons[step].disabled = !view[step].length
      buttons[step].onclick = ()=>change(step)
    }
    for (const {entry:e,level,branch,open} of view.rows) {
      const related = relatedTo(e)
      const line = part('div','','tree-line')
      line.dataset.level = String(level)
      line.style.paddingLeft = 'min('+(5+level*12)+'px,45%)'
      const toggle = ()=>change(open?'collapse':'expand',e.id)
      if (branch) {
        const arrow = action('',toggle,'disclosure','down')
        arrow.setAttribute('aria-expanded',String(open))
        arrow.setAttribute('aria-label',(open?'折叠':e.load?.length?'读取分图并展开':'展开')+e.label)
        line.append(arrow)
      }
      const b = action('',()=>{
        if (e.preview) return tools?.visit?.(e.preview.board,e.preview.node)
        if (folder(e)) {
          const owner = e.owner
          if (!owner || (open && e.id===current)) {
            if (branch) return toggle()
            for (const id of filtered?.branches??[]) expanded.add(id)
            expanded.add(e.id)
            query.value = ''
            return search()
          }
          expanded.add(e.id)
          query.value = ''
          choose(e.id)
          return
        }
        if (branch) expanded.add(e.id)
        if (query.value) {
          delete host.dataset.current
        }
        query.value = ''
        choose(e.id)
      },'tree-entry',folder(e)?'folder':'')
      if (file && !folder(e)) {
        const ext = e.label.split('.').at(-1)!
        b.append(part('small',({ts:'TS',mjs:'JS',html:'<>',json:'{}',css:'#',md:'MD'} as Record<string,string>)[ext] ?? '·',ext))
      }
      if (file) {
        if (folder(e)) b.dataset.dir = e.id
        else b.dataset.file = e.id
      } else {
        b.dataset.logic = e.preview?.node ?? e.id
        if (e.preview) b.dataset.preview = e.preview.map
      }
      b.title = [file && e.id || e.label,e.extra!==e.label && e.extra,e.note,e.preview && '打开分图 · '+e.preview.map].filter(Boolean).join('\n')
      b.append(part('span',e.label))
      if (e.preview) b.append(part('small','↗','preview-link'))
      if (related.length && e.id) {
        const exact = related.some(h=>h.direct)
        const tag = branch ? String(related.length) : exact ? '●' : '◇'
        b.dataset.impact = exact?'direct':'possible'
        b.append(part('small',tag,'source-mark'))
        const why = related.map(h=>(h.direct?'关联':'可能')+' · '+h.path+' · '+h.reason).join('\n')
        b.title = why+'\n'+b.title
        b.setAttribute('aria-label',e.label+'，'+why)
      }
      if (e.note) b.append(part('small','●','has-note'))
      if (!branch) line.classList.add('leaf')
      if (e.id===current) {
        b.setAttribute('aria-current','true')
        line.classList.add('current')
      } else if (trail.includes(e.id)) line.classList.add('ancestor')
      line.append(b)
      list.append(line)
    }
    if (!list.childElementCount) list.append(part('div','没有匹配项','hint'))
    list.scrollTop = scroll
    const active = list.querySelector('.current')
    if (reveal && active) {
      const rect = active.getBoundingClientRect(), bounds = list.getBoundingClientRect()
      if (rect.top<bounds.top || rect.bottom>bounds.bottom) list.scrollTop += rect.top-bounds.top-bounds.height/2
    }
  }
  query.oninput = ()=>{ list.scrollTop = 0; search(!query.value) }
  search(changed)
  return (hints:SourceHint[])=>{
    marks = hints
    filter.hidden = !marks.length
    if (!marks.length) onlyMarked = false
    const direct = marks.filter(h=>h.direct).length
    filter.replaceChildren(part('span','● 关联 '+direct),part('span','◇ 可能 '+(marks.length-direct)))
    filter.setAttribute('aria-pressed',String(onlyMarked))
    search(changed)
  }
}

function sizes(state:State,save:()=>void) {
  const view = state.view
  const workspace = el('#workspace')
  for (const [key,target] of [['sourceWidth','#sourceTree'],['logicWidth','#logicTree'],['relationHeight','#relations']] as const) {
    const vertical = key==='relationHeight'
    const panel = el(target)
    const grip = (vertical ? panel.firstElementChild : panel.nextElementSibling) as HTMLElement
    const set = (value:number)=>{
      view[key] = value
      workspace.style.setProperty('--'+key,value ? value+'px' : '')
    }
    set(view[key])
    const adjust = (value:number)=>set(Math.max(vertical?100:145,Math.min(vertical?workspace.clientHeight*.58:innerWidth*.23,value)))
    const size = ()=>vertical?panel.clientHeight:panel.clientWidth
    const pos = (e:PointerEvent)=>vertical?-e.clientY:e.clientX
    let origin = 0
    grip.onpointerdown = e=>{ origin = size()-pos(e); grip.setPointerCapture(e.pointerId) }
    grip.onpointermove = e=>{ if (grip.hasPointerCapture(e.pointerId)) adjust(origin+pos(e)) }
    grip.onlostpointercapture = save
    grip.ondblclick = ()=>{ set(0); save() }
    grip.onkeydown = e=>{
      const keys = vertical?['ArrowDown','ArrowUp']:['ArrowLeft','ArrowRight']
      if (!keys.includes(e.key)) return
      e.stopPropagation()
      e.preventDefault()
      adjust(size()+(keys[0]===e.key?-20:20))
      save()
    }
  }
  const toggle = el('#toggleRelations')
  function collapse() {
    el('#relations').classList.toggle('collapsed',view.collapsed)
    toggle.setAttribute('aria-expanded',String(!view.collapsed))
  }
  toggle.onclick = ()=>{ view.collapsed=!view.collapsed; collapse(); save() }
  collapse()
}

const visiblePaths = new Map<string,boolean>()
function treeSwitch(context:ProjectContext,catalog=false,keep=false) {
  const switches = el('#treeSwitch').querySelectorAll('button')
  const source = el('#sourceTree')
  const grip = el('#sourceTree + .grip')
  const title = catalog ? '工程图集' : remote ? '工程文件目录' : '关联路径'
  el('#sourceTitle').textContent = switches[0]!.textContent = title
  grip.setAttribute('aria-label',catalog?'调整工程图集宽度':'调整文件目录宽度')
  function display(visible:boolean) {
    source.hidden = grip.hidden = switches[0]!.hidden = !visible
  }
  display(catalog || remote || visiblePaths.get(context.top.id)===true)
  function show(index:number) {
    el('#workspace').dataset.tree = ['files','logic','map'][index]
    switches.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
  }
  switches.forEach((b,i)=>b.onclick=()=>show(i))
  const current = el('#workspace').dataset.tree
  show(keep && current==='logic'?1:keep && current==='files' && !source.hidden?0:2)
  return {show,display}
}

export function inspectTrees(board:Board,context:ProjectContext,marks:SourceHint[],
    choose:(id:string,file?:string)=>void,purpose:Record<string,string>) {
  const logic = logicTree(board,context.targets,{local:true})
  const index = sourceTree(context,purpose)
  const dirs = new Set(openFiles)
  const branches = openLogic?.board===board.id ? new Set(openLogic.branches) : initialBranches(logic)
  const {show} = treeSwitch(context)
  for (const hint of marks) for (const dir of index.trail(hint.path)) dirs.add(dir)
  for (const key of ['#logicTree','#sourceTree']) delete el(key).dataset.current
  return (id:string,file?:string)=>{
    const path = pathOf(board,item(board,id)!)
    const scope = index.selection(board,path)
    const active = file ?? scope.active
    tree('#logicTree',logic,{branches},id,path.map(n=>n.id),next=>choose(next))
    if (index.paths.size) tree('#sourceTree',index.source,{branches:dirs},active,index.trail(active),p=>{
      const links = index.matches(p).filter(row=>row.board.id===board.id)
      const same = links.some(row=>row.node.id===scope.owner?.id || row.node.id===id)
      choose(same?id:links[0]?.node.id??id,p)
    })(marks)
    show(2)
  }
}

export function studio(a:Pick<Controls,'board'|'n'|'pick'|'file'>,state:State,path:Item[],context:ProjectContext,
    purpose:Record<string,string>,tools:StudioActions) {
  const {board,n} = a
  const navigate = tools.visit ?? ((id:string,node?:string,file?:string)=>visit(id,node,'review',file))
  const index = sourceTree(context,purpose)
  if (!tools.catalog && state.file && !index.paths.has(state.file)) state.file=undefined
  const scope = index.selection(board,path)
  const active = state.file || scope.active
  a.file = active && !active.endsWith('/') ? active : undefined
  const boardKey = logicKey(board,!!tools.visit)
  const keep = openLogic?.board===boardKey && el('#logicTree').dataset.current===n.id
  const {show,display} = treeSwitch(context,!!tools.catalog,keep)
  for (const old of document.querySelectorAll('#projectTrees .tree-tool,#sourceTree .source-filter')) old.remove()
  const list = el('#sourceTree .tree-list')
  const input = el<HTMLInputElement>('#sourceTree input')
  input.disabled = !tools.catalog && !index.paths.size
  if (tools.visit && !tools.catalog) display(true)
  else if (!tools.catalog && !remote && !context.library && index.paths.size) {
    const toggle = action('',()=>{
      const visible = el('#sourceTree').hidden
      visiblePaths.set(context.top.id,visible)
      display(visible)
      show(visible?0:1)
      label()
    },'tree-tool')
    function label() {
      const visible = !el('#sourceTree').hidden
      toggle.textContent = visible?'收起关联路径':'查看关联路径'
      toggle.setAttribute('aria-expanded',String(visible))
    }
    toggle.setAttribute('aria-controls','sourceTree')
    label()
    el('#logicTree input').after(toggle)
  }
  if (!tools.catalog && !tools.visit && context.boards.length>1) {
    const select = document.createElement('select')
    select.className='tree-tool'
    select.setAttribute('aria-label','切换工程内脑图')
    for (const b of context.boards) select.add(new Option(root(b).label,b.id,false,b.id===board.id))
    select.onchange=()=>navigate(select.value)
    el('#logicTree input').after(select)
  }
  function locate(link:FileLink,file?:string) {
    if (link.board.id!==board.id) return navigate(link.board.id,link.node.id,file)
    const keep = file && scope.owner===link.node
    tools.pick(keep?n.id:link.node.id,file)
  }
  let mark: (marks:SourceHint[])=>void = ()=>{}
  if (tools.catalog) {
    treeButtons('#sourceTree')
    tools.catalog()
  }
  else if (index.paths.size) {
    mark = tree('#sourceTree',index.source,{branches:openFiles},active,index.trail(active),file=>{
      const links = index.matches(file)
      const local = links.filter(row=>row.board.id===board.id)
      const match = local.find(row=>row.node===scope.owner || row.node===n) ?? local[0] ?? links[0]
      if (match) locate(match,file.endsWith('/')?undefined:file)
      else tools.pick(n.id,file)
    })
  } else {
    treeButtons('#sourceTree')
    input.oninput = null
    list.replaceChildren(part('div',context.library?'进入工程后查看关联路径。':'通过「关联图与文件」绑定工程路径。','hint'))
    if (context.library) {
      const roots = context.roots ?? []
      for (const project of roots) list.append(action(projectName(project,roots),()=>navigate(project.id),'tree-tool','folder'))
      list.append(action('所有工程',()=>el('#projectMenu').click(),'tree-tool'))
    }
  }
  const logic = logicTree(board,context.targets,{catalog:!!tools.catalog,missing:tools.loadMaps?tools.missing:undefined})
  if (openLogic?.board!==boardKey) {
    openLogic = {board:boardKey,branches:initialBranches(logic)}
    delete el('#logicTree').dataset.current
  }
  tree('#logicTree',logic,openLogic,n.id,path.map(p=>p.id),a.pick,{...tools,visit:navigate})
  sizes(state,tools.save)
  const rows = el('#relationRows')
  rows.replaceChildren()
  const labels = part('div','','relation labels')
  for (const label of ['脑图 / 模块','关联路径 / 实现入口','脑图节点']) labels.append(part('span',label))
  rows.append(labels)
  const bindings = state.file ? index.matches(state.file) : scope.visible
  const title = el('#relationTitle')
  title.textContent = (state.file || (scope.owner && scope.owner!==n && bindings.some(r=>r.node===scope.owner)?'沿用上级 · '+scope.owner.label:navigationLabel(n,context.targets)))+' · '+bindings.length+' 项'
  title.title = title.textContent
  el('#annotate').onclick = tools.note
  el('#exception').onclick = tools.exception
  el<HTMLButtonElement>('#exception').disabled = !!n.locked
  if (tools.inspect) el('#inspect').onclick = tools.inspect
  for (const b of bindings) {
    const line = part('div','','relation')
    const mod = b.node.parent ? item(b.board,b.node.parent)! : root(b.board)
    if (b.board===board && (b.node===scope.owner || b.node===n)) line.classList.add('current')
    const owner = action(b.board===board?navigationLabel(mod,context.targets):root(b.board).label,()=>locate({...b,node:mod}))
    owner.title = root(b.board).label+' · '+mod.label
    const source = action('',()=>{state.tab=tools.inspect?'evidence':'review';state.pane='full';locate(b,b.file)},'relation-source')
    source.append(part('span',fileName(b.file)))
    const check = hasBuiltinIndex(b.board) && projectScope(pathOf(b.board,b.node)).check
    source.title = check && check[2]===b.file && check[3]===b.symbol ? anchor(files,check) : b.file+' · '+b.symbol
    source.append(part('small',source.title.slice(b.file.length+3)))
    const node = action('',()=>locate(b),'relation-node','aim')
    node.append(part('span',navigationLabel(b.node,context.targets)))
    node.title = '定位到 '+b.node.label
    line.append(owner,source,node)
    rows.append(line)
  }
  if (!bindings.length) {
    rows.append(part('div',context.library?'打开工程查看文件与节点的关联。':state.file?'这个文件还没有绑定节点。':'当前范围暂无关联实现。','hint'))
    if (state.file && !n.locked) rows.append(action('绑定到当前节点',()=>el('#attachMap').click(),'soft'))
  }
  const current = rows.querySelector<HTMLElement>('.current')
  rows.scrollTop = current ? current.offsetTop-labels.offsetHeight : 0
  return mark
}
