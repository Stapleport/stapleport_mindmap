import {root,type Board,type Item} from './src/core/board/desk-data.ts'
import {keyOf} from './src/core/board/workspace.ts'

export function directory(key:string) {
  return key.slice(0,Math.max(0,key.lastIndexOf('/')))
}

function repeated(titles:string[]) {
  const seen = new Set<string>(), duplicates = new Set<string>()
  for (const title of titles) {
    if (seen.has(title)) duplicates.add(title)
    seen.add(title)
  }
  return duplicates
}

// Omit the repeated prefix when a file is named after the map itself.
function distinct(label:string,key:string) {
  const file = key.slice(key.lastIndexOf('/')+1)
  if (file===label) return label+' · '+(directory(key) || '未分类')
  if (file.startsWith(label+'-')) return label+' · '+directory(key)+'/'+file.slice(label.length+1)
  return label+' · '+key
}

// A map's key is stable across title edits. Never use a display name as a target.
export function mapGroups(boards:Map<string,Board>,home:string) {
  const groups = new Map<string,string[]>()
  const labels = new Map<string,string>()
  for (const [key,b] of boards) {
    labels.set(key,root(b).label)
    if (key===home) continue
    const folder = directory(key)
    if (!groups.has(folder)) groups.set(folder,[])
    groups.get(folder)!.push(key)
  }
  const duplicates = repeated([...labels.values()])
  for (const [key,label] of labels) if (duplicates.has(label)) labels.set(key,distinct(label,key))
  return {groups,labels}
}

export type Folder = {name:string, entries:Item[]}
export function catalogView(board:Board,workspace?:Map<string,Board>) {
  const top = root(board), children = board.items.slice(1)
  const entries = children.filter(n=>n.parent===top.id && n.links?.[0]?.kind==='child'
    && n.links.slice(1).every(l=>l.kind==='reference'))
  if (!entries.length) return
  if (board.space?.root!==keyOf(board)) return
  if (workspace) {
    const targets = new Set(entries.map(n=>n.links![0]!.map))
    if (targets.size!==entries.length || targets.size!==workspace.size-1
      || [...workspace.keys()].some(k=>k!==keyOf(board) && !targets.has(k))) return
    if (new Set([...targets].map(directory)).size<2) return
  } else if (entries.length!==children.length || entries.some(n=>n.links!.length>1)) return
  const folders = new Map<string,Folder>()
  const grouped = entries.some(n=>directory(n.links![0]!.map))
  const duplicates = repeated(entries.map(n=>n.label))
  const items = [top]
  for (const n of entries) {
    const key = n.links![0]!.map
    const name = directory(key)
    // Workspace node ids cannot contain '@'. These ids stay in the view only.
    const parent = grouped ? '@folder/'+name : top.id
    const label = duplicates.has(n.label) ? distinct(n.label,key) : n.label
    const entry = {...n,label,parent}
    if (!grouped) items.push(entry)
    else {
      if (!folders.has(parent)) folders.set(parent,{name:name || '未分类',entries:[]})
      folders.get(parent)!.entries.push(entry)
    }
  }
  for (const [id,folder] of folders) {
    items.push({id,parent:top.id,label:folder.name},...folder.entries)
  }
  const groupedIds = new Set(entries.map(n=>n.id))
  items.push(...children.filter(n=>!groupedIds.has(n.id)))
  return {display:{...board,items},folders}
}
