import { bindings, edges, keyOf, projectOf } from '../../src/core/board/workspace.ts'

const key=(map,node)=>JSON.stringify([map,node])
const descending=(a,b)=>b.value-a.value

// Build an induced graph: no expanded candidate or embedding may escape the requested branch.
export function describe(boards,scored) {
  const rows=scored.map(({hit})=>({hit,text:'',code:[],links:new Map()}))
  const index=new Map(rows.map((r,i)=>[key(r.hit.map,r.hit.node),i]))
  function link(a,b,weight) {
    if (a===undefined || b===undefined || a===b) return
    for (const [from,to] of [[a,b],[b,a]]) {
      const links=rows[from].links
      links.set(to,Math.max(weight,links.get(to)??0))
    }
  }
  const owners=new Map()
  for (const b of boards) {
    const id=node=>index.get(key(keyOf(b),node))
    for (const n of b.items) {
      const i=id(n.id)
      if (i===undefined) continue
      rows[i].project=projectOf(b)
      rows[i].text=(n.notes??[]).join('。')
      if (n.parent) link(i,id(n.parent),.45)
    }
    for (const r of b.relations??[]) link(id(r.from),id(r.to),1)
    for (const {node,file,symbol,tests} of bindings(b)) {
      const i=id(node)
      if (i===undefined) continue
      rows[i].code.push([symbol,file,...tests].join(' '))
      const key=JSON.stringify([projectOf(b),file])
      if (!owners.has(key)) owners.set(key,new Set())
      owners.get(key).add(i)
    }
  }
  for (const list of owners.values()) if (list.size<=12) {
    for (const a of list) for (const b of list) link(a,b,.7)
  }
  for (const e of edges(boards)) link(index.get(key(e.from,e.node)),index.get(key(e.map,e.target)),1)
  return rows
}

// Each view is reusable across questions. Keep local wording distinct from ancestry and implementation.
export function views(rows) {
  return rows.map(({hit:{path},text,code,links,adjacent:original})=>{
    const title=path.at(-1)
    const docs=[path.join(' / ')]
    if (text) docs.push(title+'。'+text.slice(0,380))
    if (code.length) docs.push(title+'。'+code.join(' ').slice(0,320))
    const adjacent=original??[...links.keys()].slice(0,5).map(i=>rows[i].hit.path.at(-1))
    if (adjacent.length) docs.push(title+'。'+adjacent.join('、').slice(0,150))
    return docs
  })
}

function passage(row,q) {
  const {hit:{path},text,code}=row
  if (row.passage) return path.at(-1).slice(0,30)+"。"+row.passage.slice(0,110)
  const terms=new Set(q.toLowerCase().match(/[a-z0-9_]+|[\u3400-\u9fff](?=[\u3400-\u9fff])/g)??[])
  const weight=s=>[...terms].filter(t=>s.toLowerCase().includes(t)).length
  const parts=text.split(/[。\n]/).filter(Boolean)
  const selected=parts.map(s=>({s,value:weight(s)})).sort(descending).slice(0,3).map(x=>x.s)
  if (/[a-z_]{3}/i.test(q)) selected.unshift(...code.map(s=>s.split(' ').slice(0,2).join(' ')))
  return [path.at(-1),path.at(-2),...selected].filter(Boolean).join('。').slice(0,112)
}

export const isImpact=q=>/影响|依赖|涉及|关联|联动|牵涉|上下游|还要|一起改|波及|impact|depend/i.test(q)

export async function adaptive(batch,rows,infer,automatic=false) {
  const {q,scored,limit}=batch
  const impact=isImpact(q)
  const sparse=scored.map(({score:value,exact},i)=>({i,value,exact})).filter(x=>x.value>0).sort(descending)
  const exact=sparse.filter(x=>x.exact>=300)
  const result=(ranked,stats)=>({result:{hits:ranked.slice(0,limit).map(x=>scored[x.i].hit),limited:ranked.length>limit},stats})
  if (!impact && exact.length && (exact[0].exact===1000 || /^[\w./\\-]+$/.test(q) || (automatic && exact.length===1))) {
    return result(exact,{route:'exact',encoded:0})
  }
  const documents=views(rows)
  const {scores:[scores],...stats}=await infer({docs:documents.flat(),queries:[q]})
  const technical=/[a-zA-Z]{3}|[/_.]/.test(q)
  let offset=0
  const dense=documents.map((docs,i)=>{
    const values=docs.map(()=>scores[offset++])
    const best=Math.max(...values)
    return {i,value:.85*best+.15*values[0]}
  }).sort(descending)
  const ranks=new Map(sparse.map((r,k)=>[r.i,k]))
  const list=dense.map(({i,value},k)=>{
    const rank=ranks.get(i)
    const lexical=rank===undefined?0:.55*scored[i].score/sparse[0].value+.45/(1+rank/3)
    const semantic=.55*Math.max(0,1-(dense[0].value-value)*6)+.45/(1+k/3)
    const weight=technical?.55:.35
    return {i,value:weight*lexical+(1-weight)*semantic}
  }).sort(descending)
  // Require agreement and a clear lead. A close runner-up, or a question about
  // downstream effects, still needs the independent pairwise judgement.
  if (automatic && !impact && dense[0].i===sparse[0]?.i &&
      (!list[1] || list[0].value-list[1].value>=.12)) {
    return result(list,{...stats,route:'agreement',reranked:0})
  }
  const count=impact?7:automatic?3:5
  const pool=new Set(list.slice(0,count).map(x=>x.i))
  const bonus=new Map()
  for (const {i,value} of list.slice(0,3)) {
    for (const [j,w] of rows[i].links) bonus.set(j,Math.max(bonus.get(j)??0,w*value))
  }
  const extras=list.filter(x=>bonus.has(x.i)&&!pool.has(x.i))
    .map(x=>({i:x.i,value:x.value+.25*bonus.get(x.i)})).sort(descending)
  for (const {i} of extras.slice(0,impact?3:1)) pool.add(i)
  for (const {i} of exact.slice(0,3)) pool.add(i)
  const pairs=[...pool].map(i=>[q,passage(rows[i],q)])
  const {probabilities,rerankMs}=await infer({pairs})
  const neural=new Map([...pool].map((i,k)=>[i,probabilities?.[k]??0]))
  for (const x of list) {
    x.value+=(bonus.get(x.i)??0)*(impact?.24:.045)
    if (scored[x.i].exact>=300) x.value+=2
    if (probabilities) x.value+=.56*Math.sqrt(neural.get(x.i)??0)
  }
  return result(list.sort(descending),{...stats,route:impact?'relations':technical?'technical':'semantic',
    expanded:pool.size-Math.min(count,list.length),rerankMs,reranked:probabilities?.length??0,
    ...(!probabilities && {fallback:'no-reranker'})})
}
