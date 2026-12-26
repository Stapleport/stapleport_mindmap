import { clean, contentView, initialBoards, item, mapDocument, outline, pending, root, snapshot, uuid, type Board, type Binding, type Portal } from './desk-data.ts'
import { mapTitles, purposeMap, viewMap, connections, hasBuiltinIndex, scopes } from '../project/v2-project.ts'

export const keyOf = (b:Board)=>b.space?.key ?? b.id
export const groupOf = (b:Board)=>b.space?.group ?? 'local'
export const homeOf = (b:Board)=>b.space?.root ?? 'home'
export const projectOf = (b:Board)=>b.space?.id ?? 'mindmap-v2'
export const group = (all:Board[],b:Board)=>all.filter(x=>groupOf(x)===groupOf(b))

type DirectoryRow = [string,string,string,Portal['kind']?,string?]
const directories:[string,string,DirectoryRow[]][] = [
  ['v2-guide',mapTitles['v2-guide'],[
    ['purpose',mapTitles[purposeMap],purposeMap],['design',mapTitles[viewMap],viewMap],
    ['iteration',mapTitles.v2,'v2'],['review','改图、确认与归档','v2','reference','decisions'],
    ['versions','并行编辑','conflict','reference']
  ]],
  ['team','示例与练习',[
    ['agents','星湾书展领书指南','system/agent-system'],['agreement','书展网站上线检查','agreement'],['versions','并行编辑','conflict']
  ]],
  ['home','我的脑图',[['project',mapTitles['v2-guide'],'v2-guide'],['people','示例与练习','team']]],
]
// Keep the original IDs for shared links and for copies edited before 2.0.1.
const examples = new Set(directories.flatMap(([id,,entries])=>[id,...entries.map(row=>row[2])]))
export const isExample = (id:string) => examples.has(id)
export const browserHome = 'browser-home'
export function localEntry(requested:string|null,previous:string|null) {
  if (requested) return requested
  return previous && !isExample(previous) ? previous : browserHome
}
export function localSeeds(id:string):Board[] {
  if (isExample(id)) return workspaceBoards()
  if (id!==browserHome) return []
  const board = outline('未命名脑图','')
  // One fixed database key prevents two first-run tabs creating two projects.
  board.id = browserHome
  board.space = {group:uuid(),id:uuid(),key:'home',root:'home'}
  return [board]
}
const directoryAliases = new Set(directories.flatMap(([, ,entries])=>entries
  .filter(([, , ,kind])=>!kind || kind==='child').map(([id,label,map])=>JSON.stringify([id,label,map]))))
export function workspaceBoards() {
  const boards = initialBoards()
  for (const [id,label,entries] of directories) {
    const board:Board = {id,question:label,revision:0,log:[],items:[{id:'root',label}]}
    for (const [id,label,map,kind='child',target] of entries) {
      const dest = boards.find(b=>b.id===map)!
      board.items.push({id,label,parent:'root',links:[{map,kind,target:target ?? root(dest).id}]})
    }
    boards.push(board)
  }
  return boards
}
export type Edge = Portal & {from:string,node:string}
export function edges(boards:Board[]) {
  const links:Edge[] = []
  const index = new Map(boards.map(b=>[keyOf(b),b]))
  for (const b of boards) for (const n of b.items) {
    const from = keyOf(b)
    const list = [...n.links ?? []]
    if (b.id==='v2') for (const d of connections(b.id,n.id))
      list.push({kind:'reference',map:d.board,target:d.selected})
    for (const l of list) {
      const dest = index.get(l.map)
      if (dest && item(dest,l.target)) links.push({from,node:n.id,...l})
    }
  }
  return links
}
export type MapEntry = {board:Board, alias?:string, children:MapEntry[]}
export function mapDirectory(all:Board[],current:Board) {
  const boards = group(all,current)
  const byKey = new Map(boards.map(b=>[keyOf(b),b]))
  const children = new Map<string,Edge[]>(), attached = new Set<string>()
  for (const link of edges(boards)) if (link.kind==='child') {
    const list = children.get(link.from) ?? []
    list.push(link)
    children.set(link.from,list)
    attached.add(link.map)
  }
  const seen = new Set<string>()
  function branch(key:string):MapEntry {
    seen.add(key)
    const entry:MapEntry = {board:byKey.get(key)!,children:[]}
    for (const link of children.get(key)??[]) if (!seen.has(link.map)) {
      const child = branch(link.map)
      child.alias = item(entry.board,link.node)?.label
      entry.children.push(child)
    }
    return entry
  }
  const top = branch(homeOf(current))
  const detached:MapEntry[] = []
  for (const key of byKey.keys()) if (!seen.has(key) && !attached.has(key)) detached.push(branch(key))
  const others = all.filter(b=>groupOf(b)!==groupOf(current) && keyOf(b)===homeOf(b))
  return {top,detached,others,count:boards.length}
}

// Browser library roots are independent projects. A workspace package already
// defines its own boundary, including its not-yet-attached maps.
export type ProjectContext = {top:Board,boards:Board[],targets:Map<string,Board>,library:boolean,roots?:Board[]}
export function projectContext(all:Board[],current:Board):ProjectContext {
  const boards = group(all,current).map(x=>x.id===current.id?current:x)
  const targets = new Map(boards.map(b=>[keyOf(b),b]))
  const home = targets.get(homeOf(current))
  if (!home) return {top:current,boards:[current],targets,library:false}
  if (current.space) return {top:home,boards,targets,library:false}
  if (home===current) return {top:home,boards:[home],targets,library:true,roots:projectRoots(all)}
  const {top,detached} = mapDirectory(boards,current)
  function collect(entry:MapEntry):Board[] {
    return [entry.board,...entry.children.flatMap(collect)]
  }
  const branch = [...top.children,...detached].map(collect).find(tree=>tree.includes(current)) ?? [current]
  return {top:branch[0]!,boards:branch,targets,library:false}
}

export function projectRoots(all:Board[]) {
  const roots = all.filter(b=>b.space && keyOf(b)===homeOf(b))
  const home = all.find(b=>!b.space && keyOf(b)===homeOf(b))
  if (!home) return roots
  const {top,detached} = mapDirectory(all,home)
  return [...top.children,...detached].map(x=>x.board).concat(roots)
}

export function projectName(top:Board,roots:Board[]) {
  const title = root(top).label
  return roots.some(b=>b.id!==top.id && root(b).label===title) ? title+' · '+top.id.slice(0,8) : title
}

// Keep the wording of user-authored attachment points. Built-in directory
// aliases only serve as search terms once a target map is available.
export function navigationLabel(n:Board['items'][number],targets:Map<string,Board>) {
  const l = n.links?.length===1 && n.links[0]
  if (!l) return n.label
  const dest = targets.get(l.map)
  if (!dest || !item(dest,l.target)) return n.label
  if (l.kind==='reference') return '引用 · '+n.label
  const title = root(dest).label
  if (n.label===title || directoryAliases.has(JSON.stringify([n.id,n.label,l.map]))) return title
  return n.label+' → '+title
}

export function bindings(b:Board):Binding[] {
  const extra = b.items.flatMap(n=>n.files??[])
  if (!hasBuiltinIndex(b)) return extra
  return scopes.flatMap(m=>m.checks.filter(([node])=>item(b,node)).map(([node,,file,symbol])=>({node,file,symbol,tests:m.tests}))).concat(extra)
}
export type FileLink = {board:Board,node:Board['items'][number],file:string,symbol:string,test?:boolean}
export function projectLinks(context:ProjectContext) {
  const rows:FileLink[] = []
  for (const board of context.boards) {
    const index = new Map(board.items.map(n=>[n.id,n]))
    for (const {node:id,file,symbol,tests} of bindings(board)) {
      const node = index.get(id)
      if (!node) continue
      rows.push({board,node,file,symbol})
      for (const path of tests) rows.push({board,node,file:path,symbol:'测试 · '+symbol,test:true})
    }
  }
  return rows
}
export function validateLinks(boards:Board[],links:Edge[],home:string) {
  const index = new Map(boards.map(b=>[keyOf(b),new Set(b.items.map(n=>n.id))]))
  if (!index.has(home) || index.size!==boards.length) throw Error('缺少总图或图编号重复')
  const children = new Map<string,string[]>()
  const seen = new Set<string>()
  for (const l of links) {
    if (!index.get(l.from)?.has(l.node) || !index.get(l.map)?.has(l.target) || !['child','reference'].includes(l.kind))
      throw Error('跨图关联的节点不存在或类型无效')
    const key = JSON.stringify([l.from,l.node,l.map,l.target])
    if (seen.has(key)) throw Error('跨图关联重复')
    seen.add(key)
    if (l.kind==='child') {
      if (l.map===home) throw Error('总图不能作为子图，请使用引用')
      children.set(l.from,[...children.get(l.from)??[],l.map])
    }
  }
  const visiting = new Set<string>(), done = new Set<string>()
  function check(id:string) {
    if (visiting.has(id)) throw Error('子图不能循环挂接，请使用引用')
    if (done.has(id)) return
    visiting.add(id)
    for (const sub of children.get(id)??[]) check(sub)
    visiting.delete(id)
    done.add(id)
  }
  index.forEach((_,id)=>check(id))
}
export function descendants(boards:Board[],links:Edge[],start:string) {
  const seen = new Set([start])
  for (const id of seen) for (const l of links) if (l.from===id && l.kind==='child') seen.add(l.map)
  return boards.filter(b=>seen.has(keyOf(b)))
}
export function rollup(boards:Board[],links:Edge[],start:string,meta?:Workspace,sizes?:ReadonlyMap<string,number>) {
  const all = descendants(boards,links,start)
  const seen = new Set(all.map(keyOf))
  const items = all.flatMap(b=>b.items)
  const nodes = sizes?.size ? all.reduce((sum,b)=>sum+(sizes.get(keyOf(b))??b.items.length),0) : items.length
  return {maps:all.length,nodes,pending:meta?meta.maps.reduce((sum,m)=>sum+(seen.has(m.id)?m.pending?.length??0:0),0):items.filter(pending).length,
    accepted:items.filter(n=>n.state==='采纳').length,rejected:items.filter(n=>n.state==='驳回').length}
}
export function pack(boards:Board[],current:Board) {
  const all = group(boards,current).map(contentView)
  const links = edges(all)
  validateLinks(all,links,homeOf(current))
  return {format:'mindmap-workspace/1',id:projectOf(current),root:homeOf(current),links,
    maps:all.map(b=>({id:keyOf(b),revision:b.revision,document:mapDocument(b),bindings:bindings(b),
      history:b.log.slice(-100).map(({revision,focus,action,time})=>({revision,focus,action,time})),
      pending:b.items.filter(pending).map(n=>n.id)}))}
}
export function packProject(all:Board[],current:Board) {
  const context = projectContext(all,current)
  if (context.library || current.space) return pack(all,current)
  const keys = new Set(context.boards.map(keyOf))
  const data = pack(all,current)
  return {...data,root:keyOf(context.top),maps:data.maps.filter(m=>keys.has(m.id)),
    links:data.links.filter(l=>keys.has(l.from) && keys.has(l.map))}
}
export type Workspace = ReturnType<typeof pack>
function identifier(value:unknown) {
  if (typeof value!=='string' || !/^[a-zA-Z0-9_.:/-]{1,200}$/.test(value)) throw Error('无效的工程或图编号')
  return value
}
function path(value:unknown) {
  const file = clean(value,500)
  if (file.startsWith('/') || file.includes('\\') || file.includes(':') || file.split('/').includes('..')) throw Error('请使用工程内相对路径')
  return file
}
export function checkedBinding(x:Binding) {
  return {node:x.node,file:path(x.file),symbol:clean(x.symbol),tests:x.tests.map(path)}
}
export function unpack(data:Workspace) {
  if (data?.format!=='mindmap-workspace/1' || !Array.isArray(data.maps) || !data.maps.length || data.maps.length>200 ||
    !Array.isArray(data.links) || data.links.length>10000) throw Error('工作区格式无效或超过 200 张图、10000 条关联')
  const group = uuid()
  const boards = data.maps.map((m,i)=>{
    if (m.document?.format!=='mindmap/1' || !Number.isSafeInteger(m.revision) || m.revision<0) throw Error('图格式或版本无效')
    const b = snapshot(m.document,group+'-'+i)
    delete b.snapshot
    b.space = {group,id:identifier(data.id),root:identifier(data.root),key:identifier(m.id)}
    b.revision = m.revision
    for (const x of m.bindings ?? []) {
      const n=item(b,x.node)
      if (!n) throw Error('工程绑定节点不存在')
      ;(n.files??=[]).push(checkedBinding(x))
    }
    return b
  })
  validateLinks(boards,data.links,data.root)
  for (const {from,node,map,target,kind} of data.links) {
    const n = item(boards.find(b=>keyOf(b)===from)!,node)!
    ;(n.links ??= []).push({map,target,kind})
  }
  return boards
}
export function splitFiles(data:Workspace) {
  const files = new Map<string,unknown>()
  const bindings:Record<string,Binding[]> = Object.create(null)
  const maps = data.maps.map(({document,bindings:entries,...meta},i)=>{
    const file = 'maps/'+String(i+1).padStart(3,'0')+'.map.json'
    files.set(file,document)
    bindings[meta.id] = entries
    return {...meta,file}
  })
  files.set('bindings.json',bindings)
  files.set('workspace.json',{...data,maps})
  return files
}
export async function joinFiles(read:(file:string)=>Promise<any>) {
  const meta = await read('workspace.json')
  if (meta?.format!=='mindmap-workspace/1' || !Array.isArray(meta.maps) || meta.maps.length>200) throw Error('工作区目录无效')
  const bindings = await read('bindings.json')
  const maps = []
  for (const {file,...m} of meta.maps) {
    if (typeof file!=='string' || !/^maps\/[a-zA-Z0-9_-]+\.map\.json$/.test(file)) throw Error('图文件路径无效')
    maps.push({...m,document:await read(file),bindings:Object.hasOwn(bindings,m.id)?bindings[m.id]:[]})
  }
  return {...meta,maps} as Workspace
}
