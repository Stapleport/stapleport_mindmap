import type {Board} from './src/core/board/desk-data.ts'
import {checkedBinding,unpack,type Workspace} from './src/core/board/workspace.ts'

export type Edit = {map:string,node:string} & (
  | {op:'rename',text:string}
  | {op:'add',id:string,text:string}
  | {op:'note',text:string}
  | {op:'link',kind:'child'|'reference',targetMap:string,target:string}
  | {op:'bind',file:string,symbol:string}
  | {op:'archive'}
)
export type Batch = {format:'mindmap-batch/1',baseCommit:string,message:string,edits:Edit[]}
const limit = 60000

function fields(value:unknown,keys:string[]) {
  return value!==null && typeof value==='object' && !Array.isArray(value)
    && Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key))
}

function identifier(value:string) {
  if (typeof value!=='string' || !/^[a-zA-Z0-9_.:/-]{1,200}$/.test(value)) throw Error('图或节点编号无效')
}

function content(value:string,name:string,max:number) {
  if (typeof value!=='string' || !value || value.trim()!==value || value.length>max || value.includes('\0'))
    throw Error(name+'需要 1 到 '+max+' 个字符，首尾不能有空白')
}

function validate(edit:Edit) {
  if (!edit || typeof edit!=='object') throw Error('编辑操作无效')
  identifier(edit.map)
  identifier(edit.node)
  const check = (...keys:string[])=>{
    if (!fields(edit,['map','node','op',...keys])) throw Error('编辑操作字段无效')
  }
  switch (edit.op) {
    case 'add':
      check('id','text')
      identifier(edit.id)
      content(edit.text,'节点文字',300)
      return
    case 'rename':
    case 'note':
      check('text')
      if (edit.op==='note') content(edit.text,'备注',2000)
      else content(edit.text,'节点文字',300)
      return
    case 'bind':
      check('file','symbol')
      content(edit.file,'文件路径',500)
      content(edit.symbol,'函数或实现入口',200)
      checkedBinding({node:edit.node,file:edit.file,symbol:edit.symbol,tests:[]})
      if (/[\x00-\x1f\x7f]/.test(edit.file) || edit.file.split('/').some(part=>!part || part==='.'))
        throw Error('请使用工程内相对文件路径')
      return
    case 'link':
      check('kind','targetMap','target')
      identifier(edit.targetMap)
      identifier(edit.target)
      if (edit.kind!=='child' && edit.kind!=='reference') throw Error('关联类型无效')
      if (edit.targetMap===edit.map) throw Error('请关联另一张图的节点')
      return
    case 'archive':
      return check()
    default:
      throw Error('不支持这项编辑操作')
  }
}

export function batchBody(batch:Batch):string {
  if (!fields(batch,['format','baseCommit','message','edits']) || batch.format!=='mindmap-batch/1'
    || typeof batch.baseCommit!=='string' || !/^[a-f0-9]{40}$/.test(batch.baseCommit))
    throw Error('批量编辑格式或基准提交无效')
  content(batch.message,'提交说明',2000)
  if (!Array.isArray(batch.edits) || !batch.edits.length || batch.edits.length>200)
    throw Error('一次需提交 1 到 200 项编辑')
  for (const edit of batch.edits) validate(edit)
  const body = JSON.stringify(batch)
  if (body.length>limit) throw Error('批量编辑内容超过 60000 个字符，请拆分提交')
  return body
}

export function parseBatch(body:string):Batch|undefined {
  if (typeof body!=='string' || body.length>limit) return
  try {
    const batch:Batch = JSON.parse(body)
    batchBody(batch)
    const keyCount = body.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length-1
    const uniqueKeys = batch.edits.reduce((n,e)=>n+Object.keys(e).length,Object.keys(batch).length)
    if (keyCount===uniqueKeys) return batch
  } catch { return }
}

type MapData = Workspace['maps'][number]
type Tree = MapData['document']['root']
type Position = {node:Tree,parent?:Tree,depth:number}

function readBoards(data:Workspace) {
  try { return unpack(data) }
  catch (error) {
    if (error instanceof TypeError) throw Error('工程包结构无效')
    throw error
  }
}

function indexMap(map:MapData,board:Board) {
  if (!map.document.root || [map.bindings,map.history,map.document.relations].some(x=>x!==undefined && !Array.isArray(x)))
    throw Error('工程包的根节点、绑定、历史或关联格式无效')
  const nodes = new Map<string,Position>()
  function visit(node:Tree,parent?:Tree,depth=0) {
    nodes.set(node.id,{node,parent,depth})
    for (const child of node.children) visit(child,node,depth+1)
  }
  visit(map.document.root)
  const blocked = new Set(board.items.filter(n=>n.locked).map(n=>n.id))
  if (map.pending!==undefined) {
    if (!Array.isArray(map.pending) || new Set(map.pending).size!==map.pending.length) throw Error('待审节点列表无效')
    for (const id of map.pending) {
      if (!nodes.has(id)) throw Error('待审节点不存在')
      blocked.add(id)
    }
  }
  return {map,nodes,blocked,used:new Set(nodes.keys())}
}

function archive(data:Workspace,index:ReturnType<typeof indexMap>,{node,parent}:Position) {
  if (!parent) throw Error('根节点不能归档')
  const {map,blocked,nodes} = index
  if (blocked.has(parent.id)) throw Error('上级节点已锁定或待审，不能归档')
  const ids = new Set<string>()
  function collect(n:Tree) {
    if (blocked.has(n.id)) throw Error('分支含锁定或待审节点，不能归档')
    ids.add(n.id)
    n.children.forEach(collect)
  }
  collect(node)
  if (map.document.relations?.some(r=>ids.has(r.from) || ids.has(r.to))
    || data.links.some(l=>(l.from===map.id && ids.has(l.node)) || (l.map===map.id && ids.has(l.target))))
    throw Error('分支含关联，不能归档')
  if (map.bindings?.some(b=>ids.has(b.node))) throw Error('分支含文件绑定，不能归档')
  parent.children.splice(parent.children.indexOf(node),1)
  for (const id of ids) nodes.delete(id)
}

export function applyBatch(data:Workspace,batch:Batch):Workspace {
  batchBody(batch)
  const boards = readBoards(data)
  const next = structuredClone(data)
  const maps = new Map(next.maps.map((map,i)=>[map.id,indexMap(map,boards[i]!)]))
  for (const edit of batch.edits) {
    const index = maps.get(edit.map)
    const position = index?.nodes.get(edit.node)
    if (!index || !position) throw Error('目标图或节点不存在，可能已归档')
    const {map,nodes,blocked,used} = index
    const {node,depth} = position
    if (blocked.has(node.id)) throw Error('节点已锁定或待审，只能留言讨论')
    switch (edit.op) {
      case 'rename':
        if (node.label===edit.text) throw Error('节点文字没有变化')
        node.label = edit.text
        break
      case 'add': {
        if (used.has(edit.id)) throw Error('节点编号重复或已在本批归档')
        if (nodes.size>=600 || depth>=30) throw Error('单图不能超过 600 项、30 层')
        const child = {id:edit.id,label:edit.text,children:[]}
        node.children.push(child)
        nodes.set(child.id,{node:child,parent:node,depth:depth+1})
        used.add(child.id)
        break
      }
      case 'note':
        if (node.notes?.some(text=>text.trim()===edit.text)) throw Error('备注重复')
        node.notes = [...node.notes??[],edit.text]
        break
      case 'bind':
        if (map.bindings?.some(b=>b.node===node.id && b.file.trim()===edit.file && b.symbol.trim()===edit.symbol))
          throw Error('文件绑定重复')
        map.bindings ??= []
        map.bindings.push({node:node.id,file:edit.file,symbol:edit.symbol,tests:[]})
        break
      case 'link':
        if (!maps.get(edit.targetMap)?.nodes.has(edit.target)) throw Error('关联目标不存在或已归档')
        next.links.push({from:map.id,node:node.id,kind:edit.kind,map:edit.targetMap,target:edit.target})
        break
      case 'archive':
        archive(next,index,position)
        break
    }
  }
  unpack(next)
  return next
}
