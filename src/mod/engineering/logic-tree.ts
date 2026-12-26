import {item,root,type Board,type Item} from '../../core/board/desk-data.ts'
import {keyOf,navigationLabel,projectOf} from '../../core/board/workspace.ts'

export type Entry = {
  owner?:string,id:string,label:string,extra?:string,children?:Entry[],note?:string
  preview?:{map:string,board:string,node:string},load?:string[],childCount?:number
}
export type Branches = {branches:Set<string>,pending?:{keys:string[],id?:string}}
type Row = {entry:Entry,level:number,branch:boolean,open:boolean}
type View = {rows:Row[],expand:Row[],collapse:Row[]}

export function levelsOf(board:Board) {
  const levels = new Map<string,Item[]>()
  for (const n of board.items) if (n.parent) {
    const list = levels.get(n.parent) ?? []
    list.push(n)
    levels.set(n.parent,list)
  }
  return levels
}

export function logicKey(board:Board,paged:boolean) {
  return paged ? JSON.stringify([projectOf(board),keyOf(board)]) : board.id
}

export function logicTree(board:Board,targets:Map<string,Board>,
    options:{catalog?:boolean,missing?:ReadonlyMap<string,number>,local?:boolean}={}) {
  const levels = new Map<Board,ReturnType<typeof levelsOf>>()
  function children(b:Board,id:string) {
    if (!levels.has(b)) levels.set(b,levelsOf(b))
    return levels.get(b)!.get(id) ?? []
  }
  function partial(b:Board) {
    return (options.missing?.get(keyOf(b)) ?? 0)>b.items.length
  }
  type Portal = {from:string,map:string,target:string}
  function entry(b:Board,n:Item,path:Portal[]):Entry {
    const own = children(b,n.id)
    const preview = path.length ? {map:keyOf(b),board:b.id,node:n.id} : undefined
    const load = preview && partial(b) ? [preview.map] : []
    const links:{dest:Board,nodes:Item[],path:Portal[]}[] = []
    if (!options.local) for (const link of n.links??[]) {
      if (link.kind!=='child' || link.map===keyOf(board) || path.some(p=>p.map===link.map)) continue
      const dest = targets.get(link.map)
      if (!dest || !item(dest,link.target)) continue
      const nodes = children(dest,link.target)
      if (!nodes.length && partial(dest)) load.push(link.map)
      links.push({dest,nodes,path:[...path,{from:n.id,map:link.map,target:link.target}]})
    }
    let cached:Entry[]|undefined
    return {
      id:preview ? JSON.stringify([...path,n.id]) : n.id, preview, load,
      label:options.catalog?n.label:navigationLabel(n,targets),extra:n.label,note:n.notes?.at(-1),
      childCount:links.reduce((total,l)=>total+l.nodes.length,own.length),
      get children() {
        if (!cached) {
          cached = own.map(child=>entry(b,child,path))
          for (const link of links) for (const child of link.nodes) cached.push(entry(link.dest,child,link.path))
        }
        return cached
      }
    }
  }
  return entry(board,root(board),[])
}

const childCount = (e:Entry)=>e.childCount ?? e.children?.length ?? 0

export function initialBranches(tree:Entry) {
  const branches = new Set([tree.id])
  if (childCount(tree)>=100) return branches
  const first = tree.children ?? []
  if (first.reduce((total,e)=>total+childCount(e),0)<1000) {
    for (const child of first) if (!child.preview && childCount(child)) branches.add(child.id)
  }
  return branches
}

export function revealBranch(state:Branches,trail:string[]) {
  delete state.pending
  for (const id of trail) state.branches.add(id)
}

export function filterTree(tree:Entry,expanded:Set<string>,matches:(e:Entry)=>boolean) {
  const branches = new Set<string>()
  function filter(e:Entry):Entry|undefined {
    const children = e.children?.filter(child=>!e.preview || child.preview?.map===e.preview.map || expanded.has(e.id))
      .map(filter).filter(x=>!!x)
    if (!children?.length && !matches(e)) return
    if (children?.length) branches.add(e.id)
    return {...e,children,childCount:children?.length,load:undefined}
  }
  return {tree:filter(tree),branches}
}

export function treeView(tree:Entry|undefined,state:Branches,missing?:ReadonlyMap<string,number>):View {
  const view:View = {rows:[],expand:[],collapse:[]}
  function append(entry:Entry,level:number) {
    const count = childCount(entry)
    const branch = !!count || !!entry.load?.length
    const open = !!count && state.branches.has(entry.id)
    const row = {entry,level,branch,open}
    view.rows.push(row)
    if (!open) {
      if (branch) view.expand.push(row)
      return
    }
    const deepest = view.collapse[0]?.level ?? -1
    if (level>deepest) view.collapse.length = 0
    if (level>=deepest) view.collapse.push(row)
    for (const child of entry.children!) append(child,level+1)
  }
  if (tree) append(tree,0)
  const pending = state.pending
  if (pending && pending.keys.every(key=>!missing?.has(key))) {
    delete state.pending
    changeBranches(view,state,'expand',pending.id,true)
    return treeView(tree,state,missing)
  }
  return view
}

export function changeBranches(view:View,state:Branches,step:'expand'|'collapse',id?:string,loaded=false) {
  delete state.pending
  const rows = id===undefined ? view[step] : view.rows.filter(row=>row.entry.id===id)
  if (step==='expand') {
    if (id===undefined) {
      state.branches.clear()
      for (const row of view.rows) if (row.open) state.branches.add(row.entry.id)
    }
    const keys = [...new Set(rows.flatMap(row=>row.entry.load??[]))]
    if (keys.length && !loaded) {
      state.pending = {keys,id}
      return keys
    }
    for (const row of rows) state.branches.add(row.entry.id)
  } else for (const row of rows) state.branches.delete(row.entry.id)
  return []
}
