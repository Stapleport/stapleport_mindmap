import { bindings, edges, keyOf, projectOf } from '../../src/core/board/workspace.ts'
import { branchOf, children, item } from '../../src/core/board/desk-data.ts'

const key=(map,node)=>JSON.stringify([map,node])
const bindingKey=(map,{node,file,symbol})=>JSON.stringify([map,node,file,symbol])
const exception=/例外|除外|特殊情况|反例|边界情况|exceptions?\b|edge cases?\b/i

function intent(q,mode) {
  const all=mode==='related'
  const impact=/影响|依赖|涉及|关联|联动|牵涉|上下游|还要|一起改|波及|引用|子图|impact|depend|related|references?\b/i.test(q)
  const code=/实现|测试|源码|代码|函数|用例|回归|验收|\b(?:implementation|code|source|tests?|testing|regression)\b/i.test(q)
  const history=/历史|之前|当时|决定|决策|定案|采纳|拒绝|驳回|暂缓|撤销|变更|记录|history|decision|reject|approve|revert/i.test(q)
  return {all,impact,code,history,exceptions:exception.test(q)}
}

function historyIndex(boards,maps,scope) {
  const logs=new Map()
  for (const b of boards) {
    const map=keyOf(b)
    const entries=maps ? maps.find(m=>m.id===map && m.revision===b.revision)?.history : b.log
    if (!Array.isArray(entries)) continue
    for (const e of entries.slice(-100)) {
      if (!e || typeof e.focus!=='string' || typeof e.action!=='string' || !e.action.trim() ||
          !Number.isSafeInteger(e.revision) || e.revision<1 || e.revision>b.revision) continue
      const id=key(map,e.focus)
      if (!scope.has(id)) continue
      if (!logs.has(id)) logs.set(id,[])
      logs.get(id).push({revision:e.revision,action:e.action,...(Number.isFinite(e.time) && {time:e.time})})
    }
  }
  return logs
}

function fileIndex(boards,scope,sources,shown,own,add) {
  const files=new Map()
  const seen=new Map()
  const shared=new Map()
  for (const b of boards) for (const f of bindings(b)) {
    const m=keyOf(b), id=key(m,f.node)
    const sameFile=own.has(JSON.stringify([projectOf(b),f.file]))
    if (!scope.has(id) || (!sameFile && !sources.has(id))) continue
    if (sameFile) {
      if (!shared.has(f.file)) shared.set(f.file,new Map())
      shared.get(f.file).set(id,{map:m,node:f.node})
    }
    const ref=bindingKey(m,f)
    const tests=seen.get(ref)?.tests??[]
    for (const t of f.tests) {
      if (tests.length===3) break
      if (!shown.get(ref)?.includes(t) && !tests.includes(t)) tests.push(t)
    }
    if (seen.has(ref) || (shown.has(ref) && !tests.length)) continue
    const entry={file:f.file,symbol:f.symbol,tests}
    seen.set(ref,entry)
    if (!files.has(id)) files.set(id,[])
    files.get(id).push(entry)
  }
  for (const owners of shared.values()) if (owners.size<=12) {
    for (const owner of owners.values()) add(owner.map,owner.node,'shared-file')
  }
  return files
}

function supplement({boards,batch,hit,n,scope,related,kids,out,take,excerpt},want) {
  const {map,node}=hit
  const index=new Map(boards.map(b=>[keyOf(b),b]))
  const logs=want.history || want.all ? historyIndex(boards,batch.maps,scope) : new Map()
  const sources=new Map()
  function add(map,node,via) {
    const id=key(map,node)
    if (!scope.has(id) || sources.has(id)) return
    sources.set(id,{map,node,via})
  }
  add(map,node,'hit')
  for (const r of related) add(r.map,r.node,r.kind??'relation')
  for (const child of kids) add(map,child.id,'child')
  if (n.parent) add(map,n.parent,'parent')

  const includeFiles=want.all || want.code || want.impact
  const shown=new Map(out.bindings?.map(f=>[bindingKey(map,f),f.tests]))
  const own=new Set(includeFiles?bindings(index.get(map)).filter(f=>f.node===node).map(f=>JSON.stringify([projectOf(index.get(map)),f.file])):[])
  const files=includeFiles?fileIndex(boards,scope,sources,shown,own,add):new Map()
  const knownNotes=n.notes?.slice(0,2)

  const ranked=[]
  for (const [id,source] of sources) {
    const b=index.get(source.map), target=item(b,source.node)
    const history=logs.get(id)??[], links=files.get(id)??[]
    const self=source.via==='hit'
    const known=self || (source.map===map && (n.parent===source.node || out.children?.some(c=>c.node===source.node)))
    const notes=self || !(want.all || want.impact || want.exceptions)?[]:(target.notes??[]).filter(note=>!knownNotes?.includes(note))
    if (known && !notes.length && !links.length && !history.length) continue
    if (want.exceptions) notes.sort((a,b)=>Number(exception.test(b))-Number(exception.test(a)))
    const special=exception.test(target.label) || exception.test(notes[0]??'')
    const linked=['relation','reference','shared-file'].includes(source.via) || source.map!==map
    const priority=Number(want.history && !!history.length)+Number(want.exceptions && special)
      +Number(want.code && !!links.length)+Number(want.impact && !self)
    if (!want.all && !priority) continue
    const weight=priority*4+Number(self)*3+Number(linked)*2+Number(special)
    ranked.push({source,base:b.revision,label:known?null:target.label,notes,links,history,weight,score:scope.get(id).score})
  }
  ranked.sort((a,b)=>b.weight-a.weight || b.score-a.score)
  const extra=[]
  for (const {source,base,label,notes,links,history} of ranked) {
    if (extra.length===3) { out.truncated=true; break }
    const entry={...source,base}
    if (label) entry.label=excerpt(label,120)
    if (notes.length) entry.notes=take(notes,1).map(s=>excerpt(s,140))
    if (links.length) entry.bindings=take(links,1).map(({file,symbol,tests})=>({file,symbol,tests:take(tests,2)}))
    if (history.length) entry.history=take(history.slice().reverse(),2).map(e=>({...e,action:excerpt(e.action,48)}))
    const fits=()=>JSON.stringify([...extra,entry]).length<=1200
    while (entry.bindings?.[0].tests.length && !fits()) {
      out.truncated=true
      entry.bindings[0].tests.pop()
    }
    if (!fits()) {
      out.truncated=true
      continue
    }
    extra.push(entry)
  }
  if (extra.length) out.prefetched=extra
}

export function evidence(boards,batch,hit,prefetch='auto') {
  if (!['off','auto','related'].includes(prefetch)) throw Error('prefetch 应为 off、auto 或 related')
  if (!hit) return null
  const {map,node}=hit
  const scope=new Map(batch.scored.map(row=>[key(row.hit.map,row.hit.node),row]))
  const inside=(m,id)=>scope.has(key(m,id))
  const b=boards.find(b=>keyOf(b)===map)
  if (!b || b.revision!==hit.base || !inside(map,node)) return null
  const n=item(b,node)
  if (!n) return null
  const ids=new Set(branchOf(b,n).nodes.map(x=>x.id))
  const files=bindings(b).filter(x=>ids.has(x.node) && inside(map,x.node)).sort((a,b)=>Number(b.node===node)-Number(a.node===node))
  const related=[]
  for (const r of b.relations??[]) {
    if (r.from!==node && r.to!==node) continue
    const id=r.from===node?r.to:r.from
    if (inside(map,id)) related.push({map,node:id,why:r.why})
  }
  for (const l of edges(boards)) {
    if (l.from===map && l.node===node && inside(l.map,l.target)) related.push({map:l.map,node:l.target,kind:l.kind})
    if (l.map===map && l.target===node && inside(l.from,l.node)) related.push({map:l.from,node:l.node,kind:l.kind})
  }
  const out={truncated:false}
  function take(list,count) {
    if (list.length>count) out.truncated=true
    return list.slice(0,count)
  }
  const excerpt=(s,count)=>take([...s.slice(0,count*2+1)],count).join('')
  if (n.notes?.length) out.notes=take(n.notes,2).map(s=>excerpt(s,200))
  if (files.length) out.bindings=take(files,2).map(({node,file,symbol,tests})=>({node,file,symbol,tests:take(tests,2)}))
  const kids=children(b,node).filter(x=>inside(map,x.id))
  if (kids.length) out.children=take(kids,3).map(({id,label})=>({node:id,label}))
  if (related.length) out.related=take(related,3).map(r=>r.why?{...r,why:excerpt(r.why,200)}:r)
  const identifier=/^[\w./\\-]+$/.test(batch.q) && scope.get(key(map,node)).exact>=300
  if (prefetch==='related' || (prefetch==='auto' && !identifier)) {
    const want=intent(batch.q,prefetch)
    if (Object.values(want).some(Boolean)) supplement({boards,batch,hit,n,scope,related,kids,out,take,excerpt},want)
  }
  return out
}
