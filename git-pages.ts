import {project,type Project} from './git-review.ts'
import {unpack,type Workspace} from './src/core/board/workspace.ts'
import {fileIndex,fileRoots,fileRows,readFileRows,type FileIndex} from './git-file-index.ts'
import type {Batch} from './git-batch.ts'

type Page = Workspace['maps'][number]
type Tree = Page['document']['root']
type Snapshot = {sha:string,workspace:unknown}
type Loader = (slot:string)=>Promise<unknown>
const version = 'mindmap-pages/1'
const shaPattern = /^[0-9a-f]{40}$/
const hashPattern = /^[0-9a-f]{64}$/
const stale = '工程索引或分图与当前版本不符，请刷新重试'
const digest = async (value:unknown)=>{
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}

function outline(m:Page,links:Workspace['links']):Page {
  const keep = new Set(m.pending)
  for (const n of m.document.root.children.slice(0,6)) keep.add(n.id)
  for (const link of links) {
    if (link.from===m.id) keep.add(link.node)
    if (link.map===m.id) keep.add(link.target)
  }
  function prune({id,label,children}:Tree,depth=0):Tree[] {
    const shown = children.flatMap(child=>prune(child,depth+1))
    return depth===0 || keep.has(id) || shown.length ? [{id,label,children:shown}] : []
  }
  return {id:m.id,revision:m.revision,pending:m.pending ?? [],history:[],bindings:[],
    document:{format:'mindmap/1',root:prune(m.document.root)[0]!,relations:[]}}
}

export async function buildPages(workspace:Workspace,sha:string) {
  if (!shaPattern.test(sha)) throw Error(stale)
  const boards = unpack(workspace)
  const {maps:pages,root,id,links,format} = workspace
  const entries = await Promise.all(pages.map(async(m,i)=>({
    id:m.id,nodes:boards[i]!.items.length,bindings:m.bindings?.length ?? 0,hash:await digest(m)
  })))
  const maps = pages.map(m=>m.id===root?m:outline(m,links))
  const paths = fileIndex(workspace)
  const files = paths.size ? fileRows(paths) : undefined
  const sources = files ? {count:paths.size,roots:fileRoots(paths),hash:await digest(files)} : undefined
  const index = {format:version,sha,hash:await digest(workspace),entries,workspace:{format,id,root,links,maps},
    ...(sources && {sources})}
  unpack(index.workspace)
  return {index,pages,files}
}
type Index = Awaited<ReturnType<typeof buildPages>>['index']

export async function openPages(input:unknown,sha:string,load:Loader,full:()=>Promise<Snapshot>,loadFiles?:()=>Promise<unknown>) {
  if (!shaPattern.test(sha)) throw Error(stale)
  const index = input as Index | undefined
  if (!index || index.sha!==sha || index.format!==version) {
    const snapshot = await full()
    if (snapshot.sha!==sha) throw Error(stale)
    return book(project(snapshot))
  }
  const first = project({sha,workspace:index.workspace})
  const {root,maps} = first.data
  const {entries} = index
  if (!Array.isArray(entries) || entries.length!==maps.length || !hashPattern.test(index.hash)) throw Error(stale)
  for (const [i,m] of maps.entries()) {
    const entry = entries[i]
    const size = first.boards.get(m.id)!.items.length
    if (!entry || entry.id!==m.id || !hashPattern.test(entry.hash)
      || !Number.isSafeInteger(entry.nodes) || entry.nodes<size || entry.nodes>600
      || !Number.isSafeInteger(entry.bindings) || entry.bindings<0
      || m.id===root && (entry.hash!==await digest(m) || entry.nodes!==size || entry.bindings!==(m.bindings?.length ?? 0))) throw Error(stale)
  }
  const sources = index.sources
  if (sources && (!hashPattern.test(sources.hash) || !Number.isSafeInteger(sources.count)
    || sources.count<1 || sources.count>100000 || !Array.isArray(sources.roots)
    || sources.roots.length>sources.count || sources.roots.some(s=>typeof s!=='string' || !/^[^\\/:\x00-\x1f]+\/?$/.test(s) || /^\.{1,2}\/?$/.test(s)))) throw Error(stale)
  return book(first,{entries,hash:index.hash,load,full,sources,loadFiles})
}

function book(initial:Project,source?:Pick<Index,'entries'|'hash'|'sources'> & {load:Loader,full:()=>Promise<Snapshot>,loadFiles?:()=>Promise<unknown>}) {
  let current = initial
  const {sha} = current
  const slots = new Map(current.data.maps.map((m,i)=>[m.id,i]))
  const missing = new Map(source?.entries.filter(m=>m.id!==current.data.root).map(m=>[m.id,m.nodes]))
  const requests = new Map<string,Promise<void>>()
  let completing:Promise<void>|undefined, complete = !source
  async function read(key:string) {
    const i = slots.get(key)
    if (i===undefined || !source) throw Error(stale)
    const m = await source.load(String(i).padStart(3,'0')) as Page
    const entry = source.entries[i]!
    if (m?.id!==key || await digest(m)!==entry.hash) throw Error(stale)
    if (!missing.has(key)) return
    const maps = current.data.maps.with(i,m)
    const next = project({sha,workspace:{...current.data,maps}})
    if ((m.bindings?.length ?? 0)!==entry.bindings ||
      JSON.stringify(outline(m,initial.data.links))!==JSON.stringify(initial.data.maps[i])) throw Error(stale)
    if (next.boards.get(key)!.items.length!==entry.nodes) throw Error(stale)
    current = next
    missing.delete(key)
  }
  async function ensure(key:string) {
    if (!slots.has(key)) throw Error('工程中没有这张图')
    if (!missing.has(key)) return
    if (!requests.has(key)) requests.set(key,read(key).finally(()=>requests.delete(key)))
    await requests.get(key)
  }
  async function verify(snapshot:Snapshot) {
    if (snapshot.sha!==sha) throw Error(stale)
    if (!source) return project(snapshot)
    if (await digest(snapshot.workspace)!==source.hash) throw Error(stale)
    const next = project(snapshot)
    const rebuilt = await buildPages(next.data,sha)
    if (source.sources && JSON.stringify(rebuilt.index.sources)!==JSON.stringify(source.sources)
      || JSON.stringify(rebuilt.index.workspace)!==JSON.stringify(initial.data)
      || JSON.stringify(rebuilt.index.entries)!==JSON.stringify(source.entries)) throw Error(stale)
    return next
  }
  async function expand() {
    if (!source || complete) return
    current = await verify(await source.full())
    missing.clear()
    complete = true
  }
  async function everything() {
    completing ??= expand().finally(()=>{ completing = undefined })
    await completing
    return current
  }
  let files:FileIndex|undefined, loading:Promise<FileIndex>|undefined
  async function readFiles() {
    const meta = source?.sources
    if (meta && source?.loadFiles) {
      const rows = await source.loadFiles()
      if (await digest(rows)!==meta.hash) throw Error(stale)
      const paths = readFileRows(rows,slots.size)
      if (paths.size!==meta.count || JSON.stringify(fileRoots(paths))!==JSON.stringify(meta.roots)) throw Error(stale)
      return files = paths
    }
    return files = fileIndex((await everything()).data)
  }
  async function paths() {
    if (files) return files
    loading ??= readFiles().finally(()=>{ loading = undefined })
    return loading
  }
  async function ensureMany(keys:string[]) {
    const unique = [...new Set(keys)].filter(k=>missing.has(k))
    for (let i=0;i<unique.length;i+=4) await Promise.all(unique.slice(i,i+4).map(ensure))
  }
  async function restore(batch:Batch) {
    if (batch.baseCommit!==sha) return
    const keys = [...new Set(batch.edits.flatMap(e=>e.op==='link'?[e.map,e.targetMap]:[e.map]))]
    if (keys.filter(k=>missing.has(k)).length>8) await everything()
    else await ensureMany(keys)
  }
  return {
    get main(){ return current },
    get progress(){ return source?'按图加载 · 已读 '+(slots.size-missing.size)+'/'+slots.size+' 图':'整包加载' },
    get bindings(){ return source?.entries.some(e=>e.bindings>0) ?? false },
    get sources(){ return source?.sources }, get files(){ return files },
    missing,ensure,ensureMany,restore,everything,verify,paths
  }
}
export type PageBook = ReturnType<typeof book>
