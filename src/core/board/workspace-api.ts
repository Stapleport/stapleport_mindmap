import { branchOf, children, clean, item, parseProposal, pathOf, pending, root, type Board } from './desk-data.ts'
import { bindings, edges, keyOf, projectOf, rollup, unpack, type Workspace } from './workspace.ts'

import { locate } from './locate.ts'

export const descriptions = {
  'workspace.list':'从总图列出各图、版本和待审数量',
  'map.tree':'读取 map 从 node 开始的一层目录及跨图入口',
  'map.resolve':'问题首选。给出 q，一次返回候选路径、首条节点的依据摘要和检索方式。分层检索，动态选择本机模型。prefetch 可选 auto 按需预取关联资料、off 仅摘要、related 主动查关联。explain=true 查看筛选范围和实际使用的模型。可限 map 和分支 node，默认 3 项，limit 最多 10。依据不足再用 node.context',
  'map.locate':'仅定位路径。给出 q，mode 默认 lexical，可选 auto、adaptive、hybrid 或 vector。可限 map 和分支 node，默认 3 项，limit 最多 10',
  'map.search':'按 q 搜索标题、备注、实现文件和函数，可限定 map',
  'node.read':'读取 map 和 node 的内容、上级与子节点',
  'node.context':'读取节点、来源图、关联图、实现和测试路径',
  'node.impact':'读取该分支的代码绑定与相邻关系',
  'history.read':'取图或节点最近的变动摘要',
  'proposal.preview':'对照原文和拟议改字，返回可能影响的文件',
  'proposal.create':'返回待人工导入的提案 JSON，不写入原图',
  'audit.submit':'返回待人工导入的审计意见 JSON，不代替验收'
}
type Params = Record<string,unknown>
const brief = ({id,label}:{id:string,label:string})=>({id,label})
export function reviewPacket(board:Board,data:Params) {
  const n = typeof data.node==='string' && item(board,data.node)
  if (data.format!=='mindmap-review/1' || !n || data.workspace!==projectOf(board) || data.map!==keyOf(board)
    || data.base!==board.revision || data.before!==n.label) throw Error('工程、节点或版本已变，请重新取材')
  if (data.kind==='audit') return {action:'讨论' as const,text:clean('审计意见 · '+clean(data.summary,450)+'\n依据 · '+clean(data.basis,300),800)}
  if (data.kind!=='proposal' || n.locked || pending(n)) throw Error('无法提案，请检查只读标记、待审项和提案类型')
  const {title,text,why,basis,example} = data
  const proposal = parseProposal(board,n,JSON.stringify({id:board.id,node:n.id,base:board.revision,title,text,why,basis,example}))
  if (proposal.text===n.label) throw Error('建议与原文相同')
  return {action:'提案' as const,proposal}
}
export function invoke(data:Workspace,op:string,p:Params={}) {
  const boards = unpack(data)
  if (op==='map.locate') return locate(boards,p)
  const links = edges(boards)
  if (op==='workspace.list') return {workspace:data.id,root:data.root,maps:boards.map((b,i)=>({
    map:keyOf(b),root:root(b).id,title:root(b).label,revision:b.revision,nodes:b.items.length,pending:data.maps[i]?.pending?.length ?? 0}))}
  if (op==='map.search') {
    const q = clean(p.q).toLowerCase()
    const hits = []
    for (const b of boards) if (!p.map || p.map===keyOf(b)) {
      const bound = bindings(b)
      for (const n of b.items) {
        if (![n.label,...n.notes??[],...bound.filter(x=>x.node===n.id).map(x=>x.file+' '+x.symbol)].join(' ').toLowerCase().includes(q)) continue
        hits.push({map:keyOf(b),...brief(n)})
        if (hits.length===50) return {hits,limited:true}
      }
    }
    return {hits,limited:false}
  }
  const map = p.map ?? data.root
  const b = boards.find(x=>keyOf(x)===map), m = data.maps.find(x=>x.id===map)
  if (!b || !m) throw Error('未找到脑图')
  const n = item(b,clean(p.node ?? root(b).id))
  if (!n) throw Error('未找到节点')
  const base = {workspace:data.id,map:m.id,node:n.id,base:b.revision}
  if (op==='history.read') return (m.history??[]).filter(x=>!p.node || x.focus===n.id).slice(-20)
  const at = (id:string)=>links.filter(l=>l.from===map && l.node===id)
  const childrenList = children(b,n.id).map(x=>({...brief(x),links:at(x.id)}))
  const info = {...base,label:n.label,locked:!!n.locked,pending:!!m.pending?.includes(n.id),links:at(n.id),children:childrenList}
  if (op==='map.tree') {
    const {maps,nodes,pending} = rollup(boards,links,m.id,data)
    return {...info,summary:{maps,nodes,pending}}
  }
  const detail = {...info,notes:n.notes??[],ancestors:pathOf(b,n).slice(0,-1).map(brief)}
  if (op==='node.read') return detail
  const ids = new Set(branchOf(b,n).nodes.map(x=>x.id))
  const impact = {bindings:bindings(b).filter(x=>ids.has(x.node)),relations:b.relations?.filter(x=>ids.has(x.from)||ids.has(x.to))??[],
    incoming:links.filter(x=>x.map===map && ids.has(x.target)),outgoing:links.filter(x=>x.from===map && ids.has(x.node))}
  if (op==='node.impact') return {...base,...impact}
  if (op==='node.context') return {...detail,...impact,parents:links.filter(l=>l.kind==='child' && l.map===map)}
  if (!['proposal.preview','proposal.create','audit.submit'].includes(op)) throw Error('不支持此操作')
  if (p.base!==b.revision || p.map!==m.id || p.node!==n.id || p.before!==n.label) throw Error('需要当前 map、node、base 和 before 原文')
  const {title,text,why,example,basis,summary} = p
  const audit = op==='audit.submit'
  if (!audit && info.pending) throw Error('节点已有待审项')
  const packet = {format:'mindmap-review/1',...base,before:n.label,...(audit ? {kind:'audit',summary,basis}:{kind:'proposal',title,text,why,example,basis})}
  reviewPacket(b,packet)
  return op==='proposal.preview' ? {before:n.label,after:text,...impact} : packet
}
