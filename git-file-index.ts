import type {Workspace} from './src/core/board/workspace.ts'

// Keep paths out of the initial map payload. Within a directory, store each
// filename once. Its numeric pointers are map positions, never URLs or paths
// that the browser should open on a host.
type Row = [string,...[string,...number[]][]]
export type FileRows = Row[]
export type FileIndex = Map<string, number[]>
const invalid = '工程目录格式无效'
const limit = 100000

function relative(path:string) {
  if (typeof path!=='string' || !path || path.length>500 || path!==path.trim()
    || /[\\:\x00-\x1f\x7f]/.test(path) || path.split('/').some(s=>!s || s==='.' || s==='..'))
    throw Error(invalid)
  return path
}

export function fileIndex(data:Workspace):FileIndex {
  const paths:FileIndex = new Map()
  data.maps.forEach((map,i)=>{
    for (const {file,tests} of map.bindings ?? []) for (const path of [file,...tests]) {
      const key = relative(path.trim())
      const ids = paths.get(key) ?? []
      if (ids.at(-1)!==i) ids.push(i)
      paths.set(key,ids)
    }
  })
  if (paths.size>limit) throw Error(invalid)
  return paths
}

export function fileRows(paths:FileIndex):FileRows {
  const dirs = new Map<string,Row>()
  for (const path of [...paths.keys()].sort()) {
    const at = path.lastIndexOf('/')+1
    const dir = path.slice(0,at), name = path.slice(at), ids = paths.get(path)!
    let row = dirs.get(dir)
    if (!row) { row = [dir]; dirs.set(dir,row) }
    row.push([name,...ids])
  }
  return [...dirs.values()]
}

export function readFileRows(rows:unknown,maps:number):FileIndex {
  if (!Array.isArray(rows) || rows.length>limit) throw Error(invalid)
  const paths:FileIndex = new Map()
  for (const row of rows) {
    if (!Array.isArray(row) || row.length<2) throw Error(invalid)
    const [directory,...items] = row
    if (typeof directory!=='string' || directory && !directory.endsWith('/')) throw Error(invalid)
    for (const value of items) {
      const [name,...ids] = Array.isArray(value)?value:[]
      if (typeof name!=='string' || name.includes('/') || !ids.length || ids.length>maps
        || ids.some((id,i)=>!Number.isInteger(id) || id<0 || id>=maps || i>0 && ids[i-1]>=id)) throw Error(invalid)
      const path = relative(directory+name)
      if (paths.has(path) || paths.size>=limit) throw Error(invalid)
      paths.set(path,ids)
    }
  }
  return paths
}

export function fileRoots(paths:FileIndex) {
  return [...new Set(Array.from(paths.keys(),path=>path.slice(0,path.indexOf('/')+1) || path))].sort()
}

// Replace the slots we have opened with their current bindings, including
// staged edits. Never turn an unbound path into a link via filename matching.
export function visibleFiles(data:Workspace,missing:ReadonlyMap<string,number>,base?:FileIndex) {
  const paths = fileIndex(data)
  if (base && missing.size) for (const [path,slots] of base) {
    const more = slots.filter(i=>missing.has(data.maps[i]!.id))
    if (more.length) paths.set(path,[...paths.get(path)??[],...more])
  }
  return paths
}

export function fileTarget(data:Workspace,file:string,map:string,node:string) {
  let found:{key:string,id:string}|undefined
  for (const m of data.maps) for (const binding of m.bindings ?? []) {
    if (![binding.file,...binding.tests].some(path=>path.trim()===file)) continue
    const hit = {key:m.id,id:binding.node}
    if (m.id===map && binding.node===node) return hit
    if (!found || m.id===map && found.key!==map) found = hit
  }
  if (!found) throw Error('找不到当前文件的关联节点，请刷新后重试。')
  return found
}
