import { mapTitles } from '../../core/project/v2-project.ts'
import { group, keyOf, navigationLabel } from '../../core/board/workspace.ts'
import maps from '../../core/board/maps.json' with { type: 'json' }
import { sample, start } from './sample.ts'
import { assemble, type Topic } from './tree.ts'
import { contentView, snapshot, type Board } from '../../core/board/desk-data.ts'

export function readerMap(board: Board) {
  const index = new Map<string, Topic>()
  for (const source of board.items) {
    const parent = source.parent ? index.get(source.parent) : undefined
    const topic: Topic = {
      id: source.id, parent, order: parent?.children.length ?? 0, depth: parent ? parent.depth + 1 : 0,
      name: source.label, children: []
    }
    index.set(topic.id, topic)
    parent?.children.push(topic)
  }
  for (const {from,to,why} of board.relations ?? []) {
    const a = index.get(from), b = index.get(to)
    if (!a || !b || a===b) continue
    for (const [node,target] of [[a,b],[b,a]] as const) {
      const links = node.links ??= []
      links.push({id:target.id,why})
    }
  }
  const book = assemble(index.values().next().value!, index)
  for (const [i,entry] of book.entries.entries()) {
    const item = board.items[i]!
    entry.terms += ' ' + [item.proposal?.text,...item.notes ?? []].join(' ').toLowerCase()
  }
  return book
}

export function portalOutline(board:Board,all:Board[]) {
  const dest = new Map(group(all,board).map(b=>[keyOf(b),b]))
  const previews = new Map<string,{board:string,node:string,title:string}>()
  const items = board.items.map(n=>({...n,label:navigationLabel(n,dest)}))
  const used = new Set(items.map(x=>x.id))
  const parents = new Set(items.map(x=>x.parent))
  for (const entry of board.items) {
    const link = entry.links?.[0]
    if (parents.has(entry.id) || entry.links?.length!==1 || link?.kind!=='child') continue
    const child = dest.get(link.map)
    if (!child) continue
    for (const n of child.items) {
      if (n.parent!==link.target) continue
      let id = 'preview/'+entry.id+'/'+n.id
      while (used.has(id)) id+='_'
      used.add(id)
      const next = n.links?.length===1 ? n.links[0] : undefined
      const target = next && dest.get(next.map)
      previews.set(id,target && target.items.some(x=>x.id===next.target)
        ? {board:target.id,node:next.target,title:navigationLabel(n,dest)}
        : {board:child.id,node:n.id,title:n.label})
      items.push({id,label:navigationLabel(n,dest),parent:entry.id})
    }
  }
  return {book:readerMap({...board,items}),previews}
}

export const choices = [
  ...maps.map(map => ({ key: map.target, label: mapTitles[map.target as keyof typeof mapTitles] ?? map.root.label })),
  { key: 'large', label: '大图 · 5,556' },
  { key: 'small', label: '小图 · 23' }
]

export function openMap(key: string | null) {
  const demo = key === 'small' || key === 'large'
  const source = demo ? undefined : maps.find(map => map.target === key) ?? maps[0]!
  const book = source ? readerMap(contentView(snapshot(source,source.target))) : sample(key === 'small')
  const levels = book.entries.reduce((max, { node }) => Math.max(max, node.depth + 1), 1)
  return { ...book, source, key: source?.target ?? key!, levels, start: source ? book.root.id : start }
}
