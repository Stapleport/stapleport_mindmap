import {item,pathOf,type Board,type Item} from './src/core/board/desk-data.ts'
import {levelsOf} from './src/mod/engineering/logic-tree.ts'
import type {PageBook} from './git-pages.ts'

export type FileFocus = {label:string,paths:string[],load:string[]}

function bindings(nodes:Item[],label:string):FileFocus {
  const entries = nodes.flatMap(n=>n.files ?? [])
  const paths = new Set(entries.map(entry=>entry.file))
  for (const entry of entries) for (const test of entry.tests) paths.add(test)
  return {label,paths:[...paths],load:[]}
}

export function fileFocus(board:Board,node:Item,targets:Map<string,Board>,
    missing:ReadonlyMap<string,number>,file?:string,selected=true):FileFocus {
  if (file) return {label:'当前文件',paths:[file],load:[]}
  if (node.files?.length) return bindings([node],'直接关联')
  const empty:FileFocus = {label:'暂无关联文件',paths:[],load:[]}
  if (!selected) return {...empty,label:'选择业务节点定位文件'}
  const seen = new Set<Item>([node])
  const levels = new Map<Board,ReturnType<typeof levelsOf>>()
  type Entry = {board:Board,node:Item}
  let layer:Entry[] = [{board,node}]
  while (layer.length) {
    const next:Entry[] = []
    const load = new Set<string>()
    const add = (b:Board,n?:Item)=>{
      if (!n || seen.has(n)) return
      seen.add(n)
      next.push({board:b,node:n})
    }
    for (const {board:b,node:n} of layer) {
      if (!levels.has(b)) levels.set(b,levelsOf(b))
      for (const child of levels.get(b)!.get(n.id) ?? []) add(b,child)
      if (b!==board || !node.parent && n!==node || node.id.startsWith('@folder/')) continue
      for (const link of n.links ?? []) {
        if (link.kind!=='child') continue
        const dest = targets.get(link.map)
        if (!dest) continue
        if (missing.has(link.map)) load.add(link.map)
        else add(dest,item(dest,link.target))
      }
    }
    if (load.size) return {label:'点击节点定位关联文件',paths:[],load:[...load]}
    const matches = next.filter(e=>e.node.files?.length)
    if (matches.length) return bindings(matches.map(e=>e.node),'下级关联')
    layer = next
  }
  const owner = pathOf(board,node).findLast(n=>n.files?.length)
  return owner ? bindings([owner],'沿用上级') : empty
}

export async function loadFocus(book:PageBook,board:Board,node:Item,focus:FileFocus) {
  while (focus.load.length) {
    await book.ensureMany(focus.load)
    focus = fileFocus(board,node,book.main.boards,book.missing)
  }
}

export async function ensureFocus(book:PageBook,key:string,id?:string) {
  await book.ensure(key)
  if (!id || !book.bindings || !book.missing.size) return
  const board = book.main.boards.get(key)!
  const node = item(board,id)
  if (node) await loadFocus(book,board,node,fileFocus(board,node,book.main.boards,book.missing))
}
