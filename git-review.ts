import {item, type Board} from './src/core/board/desk-data.ts'
import {keyOf, unpack, type Workspace} from './src/core/board/workspace.ts'
import {applyBatch,type Batch} from './git-batch.ts'
import {describe} from './git-stage.ts'

type Snapshot = {sha:string, workspace:unknown}
export type Request = {format:'mindmap-request/1',map:string,node:string,baseCommit:string,message:string}
export type Decision = 'accept'|'reject'|'discuss'

export function project(snapshot:Snapshot) {
  const data = snapshot.workspace as Workspace
  const boards = unpack(data)
  return {sha:snapshot.sha,data,boards:new Map(boards.map(b=>[keyOf(b),b]))}
}
export type Project = ReturnType<typeof project>

export function requestFor(baseCommit:string,board:Board,node:string,text:string):Request {
  if (!item(board,node)) throw Error('请在原图中选择节点再留言')
  const message = text.trim()
  if (!message || message.length>2000) throw Error('请写下 1 到 2000 个字符的说明')
  return {format:'mindmap-request/1',baseCommit,map:keyOf(board),node,message}
}

export function parseRequest(body:string):Request|undefined {
  try {
    const r = JSON.parse(body)
    const id = (x:unknown)=>typeof x==='string' && /^[a-zA-Z0-9_.:/-]{1,200}$/.test(x)
    if (r?.format==='mindmap-request/1' && Object.keys(r).length===5 && id(r.map) && id(r.node)
      && typeof r.baseCommit==='string' && /^[a-f0-9]{40}$/.test(r.baseCommit)
      && typeof r.message==='string' && r.message.trim() && r.message.length<=2000) return r
  } catch { return }
}

export function compare(main:Project,proposal:Project,request:Request|Batch) {
  if (main.sha!==request.baseCommit) throw Error('主分支已变化，请刷新后重新提议')
  if (request.format==='mindmap-batch/1') {
    const expected = JSON.stringify(applyBatch(main.data,request))
    if (main.sha===proposal.sha || expected===JSON.stringify(main.data)) throw Error('整批修改没有变化')
    if (expected!==JSON.stringify(proposal.data)) throw Error('提案与批量修改不一致，请在 GitHub 检查完整差异')
    const rows = describe(main,request.edits)
    const lines = (key:'before'|'after')=>rows.map((r,i)=>(i+1)+'. '+r[key]).join('\n')
    return {before:lines('before'),after:lines('after'),baseCommit:main.sha,proposalCommit:proposal.sha}
  }
  const {map,node} = request
  const current = main.boards.get(map), proposed = proposal.boards.get(map)
  const original = current && item(current,node)
  const change = proposed && item(proposed,node)
  const source = main.data.maps.find(m=>m.id===map)
  if (!original || !change || !source || original.locked || source.pending?.includes(node))
    throw Error('节点不存在、已锁定或有待处理的提案')
  if (change.label===original.label || main.sha===proposal.sha) throw Error('节点文字没有变化')

  const expected = structuredClone(main.data)
  const tree = expected.maps.find(m=>m.id===map)!.document.root
  function replace(n:typeof tree):boolean {
    if (n.id!==node) return n.children.some(replace)
    n.label = change!.label
    return true
  }
  if (!replace(tree) || JSON.stringify(expected)!==JSON.stringify(proposal.data))
    throw Error('提案含其他改动，请在 GitHub 检查完整差异')
  return {before:original.label,after:change.label,baseCommit:main.sha,proposalCommit:proposal.sha}
}

export function review(diff:ReturnType<typeof compare>,decision:Decision,text:string) {
  const message = text.trim()
  if (message.length>2000 || (decision==='discuss' && !message)) throw Error('请写下讨论内容，限 2000 字')
  return {format:'mindmap-review/1',baseCommit:diff.baseCommit,proposalCommit:diff.proposalCommit,decision,message}
}
