import type { ProjectContext } from '../../core/board/workspace.ts'
import { inspectTrees, studio, type StudioActions } from './studio.ts'
import files from 'virtual:v2-index'
import { children, item, pathOf, type Board, type Item } from '../../core/board/desk-data.ts'
import { action, hint, part, type Controls } from '../../shared/ui/controls.ts'
import { relationsFor, fileTarget, modules, scopes, projectScope, directoryOf, directoryTarget, type SourceFile } from '../../core/project/v2-project.ts'
import type { State } from '../windows/window-layout.ts'
import { el } from '../../shared/ui/ui.ts'

const checks = scopes.flatMap(m=>m.checks)
const parent = (path:string) => path.slice(0,path.lastIndexOf('/')+1)
const folders = new Set([''])
for (const file of files)
  for (let p=parent(file.path);p;p=parent(p.slice(0,-1))) folders.add(p)

const purpose:Record<string,string> = {
  'src/':'V2 源码',
  'src/app/':'页面入口与工作台装配',
  'src/core/':'数据模型、存储与校验',
  'src/core/board/':'脑图、大纲与版本事务',
  'src/core/project/':'需求、代码与测试的关联',
  'src/core/audit/':'任务格式与引文校验',
  'src/shared/':'跨模块共用组件',
  'src/shared/ui/':'控件、弹窗和页面跳转',
  'src/mod/':'业务模块',
  'src/mod/reading/canvas/':'排布、绘制与交互',
  'src/mod/reading/guide/':'按问题阅读',
  'src/mod/engineering/trace/':'样本工程互查',
  'examples/':'样本工程', 'test/':'自动化测试'
}
const domain = (id:string) => directoryOf(scopes.find(m=>m.id===id)!)
for (const m of scopes) purpose[domain(m.id)] = m.label

export function previewTrees(board:Board,marks:Parameters<typeof inspectTrees>[2],choose:Parameters<typeof inspectTrees>[3],context:ProjectContext) {
  return inspectTrees(board,context,marks,choose,purpose)
}

function option(label:string,go:()=>void,active:boolean,sub?:string,glyph='') {
  const b = action('',go,'option',glyph)
  b.append(part('span',label))
  if (sub) b.append(hint(sub))
  b.setAttribute('aria-current',String(active))
  return b
}
function needs(board:Board,path:Item[],left:HTMLElement,right:HTMLElement,choose:(id:string)=>void) {
  const group = path[1]
  const groups = children(board,'root')
  left.append(part('h3','需求模块'),option('全部需求',()=>choose('root'),!group,'','stack'))
  for (const m of groups) {
    const button = option(m.label,()=>choose(m.id),group===m,'','folder')
    button.append(part('small',String(children(board,m.id).length)))
    left.append(button)
  }
  const list = group ? children(board,group.id) : groups.flatMap(m=>children(board,m.id))
  right.append(part('h3',(group?.label ?? '全部需求')+' · '+list.length+' 项'))
  if (!list.length) right.append(hint('用下方「＋ 子节点」添加需求。'))
  let previous = ''
  for (const n of list) {
    if (!group && n.parent && previous!==n.parent) {
      previous = n.parent
      right.append(part('h4',item(board,n.parent)!.label))
    }
    const check = checks.find(c=>c[0]===n.id)
    const extra = children(board,n.id)
    const b = option(n.label,()=>choose(n.id),path[2]===n,check?.[2].split('/').pop() ?? (scopes.some(m=>m.id===n.id)?domain(n.id):'本机新增'))
    b.dataset.need = n.id
    const latest = n.notes?.at(-1)
    if (latest) {
      const note = part('small','备注 · '+latest,'remark')
      note.title = latest
      b.append(note)
    }
    const count = extra.filter(x=>x.label.startsWith('例外 · ')).length
    if (count) b.append(part('small',count+' 条例外','exception'))
    right.append(b)
    if (path[2]===n) {
      for (const branch of path.slice(2)) {
        for (const sub of children(board,branch.id)) {
          const subBtn = option(sub.label,()=>choose(sub.id),sub===path.at(-1))
          subBtn.classList.add('subitem')
          right.append(subBtn)
        }
      }
    }
  }
}

function engineering(a:Controls,state:State,left:HTMLElement,right:HTMLElement,select:(path:string)=>void,go:(dir:string)=>void) {
  const folder = state.folder!
  const subfolders = (dir:string)=>[...folders].filter(p=>p && parent(p.slice(0,-1))===dir).sort()
  function shortcut(path:string,name:string,active:boolean,sub?:string) {
    const b = option(name,()=>go(path),active,'','folder')
    b.dataset.folder = path
    if (sub) b.append(part('small',sub))
    left.append(b)
  }
  left.append(part('h3','项目目录'))
  shortcut('','项目根目录',!folder)
  for (const p of subfolders('').sort((a,b)=>Number(b==='src/')-Number(a==='src/')))
    shortcut(p,p.slice(0,-1),p==='src/' ? p===folder : folder.startsWith(p),purpose[p])
  left.append(part('h4','业务模块'))
  shortcut('src/mod/','src/mod',folder==='src/mod/','全部模块')
  for (const m of modules)
    shortcut(domain(m.id),m.id,folder.startsWith(domain(m.id)),item(a.board,m.id)?.label)
  left.append(part('h4','入口与基础代码'))
  for (const p of subfolders('src/').filter(p=>p!=='src/mod/'))
    shortcut(p,p.slice(4,-1),folder.startsWith(p),purpose[p]?.split('、')[0])
  const query = document.createElement('input')
  query.type = 'search'
  query.placeholder = '全工程查文件或函数'
  query.setAttribute('aria-label',query.placeholder)
  const list = part('div','','entries')
  right.append(query,list)
  const tile = (file:SourceFile,global:boolean) => {
    const names = scopes.filter(m=>m.files.includes(file.path) || m.tests.includes(file.path))
      .map(m=>item(a.board,m.id)?.label ?? m.label+'（已归档）')
    const b = option(global ? file.path : file.path.slice(folder.length),()=>select(file.path),
      state.file===file.path,file.layer+' · '+names.join(' / '))
    b.dataset.file = file.path
    return b
  }
  function show() {
    const q = query.value.trim().toLowerCase()
    list.replaceChildren()
    if (!q) {
      const trail = part('div','','folder-path')
      trail.append(action('项目',()=>go(''),'flat'))
      let path = ''
      for (const name of folder.split('/').filter(Boolean)) {
        path += name+'/'
        const link = path
        trail.append(part('span','/'),action(name,()=>go(link),'flat'))
      }
      list.append(trail)
      if (folder) list.append(action('上一级',()=>go(parent(folder.slice(0,-1))),'flat','back'))
      for (const p of subfolders(folder)) {
        const b = option(p.slice(folder.length)+'  ›',()=>go(p),false,'','folder')
        b.dataset.folder = p
        const count = files.filter(f=>f.path.startsWith(p)).length
        b.append(part('small',[purpose[p],count+' 个文件'].filter(Boolean).join(' · ')))
        list.append(b)
      }
    }
    const found = files.filter(f=>q ? [f.path,...f.symbols.map(s=>s.name)].some(t=>t.toLowerCase().includes(q)) : parent(f.path)===folder)
    if (q) list.append(part('h3','匹配 '+found.length+' 个文件'))
    for (const f of found) list.append(tile(f,!!q))
    list.scrollTop = 0
    if (!q) reveal(list)
  }
  query.oninput = show
  show()
}
function reveal(container:HTMLElement) {
  const active = container.querySelector<HTMLElement>('[aria-current=true]')
  if (active && active.getBoundingClientRect().bottom>container.getBoundingClientRect().bottom) active.scrollIntoView({block:'center'})
}

export function columns(a:Controls,state:State,render:()=>void,tools:StudioActions,context:ProjectContext) {
  const path = pathOf(a.board,a.n)
  const {group:module,check} = projectScope(path)
  const surface = state.surface ?? 'needs'
  const host = el('#columns')
  const home = el('#studioHome')
  const integrated = surface==='studio' && state.pane!=='inspector'
  document.body.classList.toggle('studio',integrated)
  for (const id of ['#projectTrees','#treeSwitch','#relations']) el(id).hidden = !integrated
  const directory = (surface==='files' || surface==='needs') && state.pane!=='inspector'
  document.body.classList.toggle('catalog',directory)
  home.hidden = state.pane==='inspector' || (integrated && state.pane==='full')
  host.hidden = !directory
  function switchTo(target:'files'|'needs'|'studio',id?:string) {
    state.surface = target
    state.tab = target==='studio' ? 'review' : 'evidence'
    state.pane = 'full'
    if (id) a.pick(id)
    else render()
  }
  function select(file:string) {
    const match = fileTarget(file,check?.[0] ?? module?.id)
    const id = match && !item(a.board,match) ? relationsFor(undefined,file).find(b=>item(a.board,b.id))?.id ?? match : match
    if (!id) return
    state.file = file
    state.folder = parent(file)
    const next = id===check?.[0] ? a.n.id : id
    if (integrated) tools.pick(next,file)
    else switchTo('files',next)
  }
  const choose = (id:string)=>integrated ? a.pick(id) : switchTo('needs',id)
  home.setAttribute('aria-current',String(integrated))
  home.onclick = () => { if (!integrated || state.pane!=='full') switchTo('studio') }
  if (surface==='files') {
    const current = check?.[0] ?? a.n.id
    // Older saved window layouts used a flat src/ path. Only migrate unique matches.
    if (state.file && /^src\/[^/]+$/.test(state.file)) {
      const matches = files.filter(f=>f.path.startsWith('src/') && f.path.endsWith(state.file!.slice(3)))
      if (matches.length===1) {
        state.file = matches[0]!.path
        state.folder = parent(state.file)
      }
    }
    const linked = state.file && fileTarget(state.file,current)===current
    if (surface==='files' && !linked && (state.file || check)) {
      state.file = check?.[2]
      state.folder = state.file ? parent(state.file) : undefined
    }
    if (!state.file && module && !state.folder?.startsWith(domain(module.id))) state.folder = domain(module.id)
    if (state.folder===undefined || !folders.has(state.folder)) state.folder = 'src/'
  }
  function go(dir:string) {
    state.file = undefined
    state.folder = dir
    const owner = scopes.find(m=>dir.startsWith(domain(m.id)))
    switchTo('files',owner?.id ?? directoryTarget(dir) ?? 'root')
  }
  let mark
  if (integrated) {
    host.replaceChildren()
    mark = studio(a,state,path,context,purpose,tools)
  } else {
    for (const list of document.querySelectorAll('#projectTrees .tree-list,#relationRows')) list.replaceChildren()
  }
  if (directory) {
    const left = part('div','','directory')
    const right = part('div','','listing')
    host.replaceChildren(left,right)
    if (surface==='needs') needs(a.board,path,left,right,choose)
    else engineering(a,state,left,right,select,go)
    reveal(left)
    if (surface==='needs') reveal(right)
    el('#stats').textContent = surface==='needs' ? scopes.length+' 个组件与模块' : files.length+' 个文件'
  }
  const browse = (id?:string) => go(id ? domain(id) : 'src/')
  return {select,choose,browse,mark,file:surface==='files' || surface==='studio'?state.file:undefined}
}
