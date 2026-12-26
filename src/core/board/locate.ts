import { clean, item, pathOf, type Board } from './desk-data.ts'
import { bindings, keyOf } from './workspace.ts'

// Query-local sparse vectors. Keep only terms in the question, never a second copy of the workspace.
function terms(value:string) {
  const out=new Set<string>()
  for (const word of value.toLowerCase().match(/[a-z0-9]+|\p{Script=Han}+/gu)??[]) {
    if (/^[a-z0-9]/.test(word)) out.add(word)
    else for (let i=0;i<word.length;i++) {
      out.add(word[i]!)
      if (i) out.add(word.slice(i-1,i+1))
    }
  }
  return out
}
export function candidates(boards:Board[],p:Record<string,unknown>) {
  const q=clean(p.q).toLowerCase().replaceAll('\\','/')
  const limit=p.limit===undefined?3:p.limit
  if (typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>10) throw Error('limit 应为 1 到 10 的整数')
  const scope=boards.filter(b=>p.map===undefined || keyOf(b)===p.map)
  if (!scope.length) throw Error('未找到脑图')
  const branch=p.node===undefined?undefined:clean(p.node)
  if (branch && (!p.map || !item(scope[0]!,branch))) throw Error('请指定分支所属的图和节点')
  const query=terms(q)
  const freq=new Map<string,number>()
  const rows=scope.flatMap(b=>{
    const files=bindings(b)
    return b.items.flatMap(n=>{
      const path=pathOf(b,n)
      if (branch && !path.some(x=>x.id===branch)) return []
      const vector=new Map<string,number>()
      const add=(text:string,weight:number)=>{
        for (const t of terms(text)) if (query.has(t)) vector.set(t,Math.max(vector.get(t)??0,weight))
      }
      const label=n.label.toLowerCase()
      let exact=label===q || n.id.toLowerCase()===q?1000:label.includes(q)?80:0
      add(n.label,4)
      add(n.id,1)
      add(path.slice(0,-1).map(x=>x.label).join(' '),1)
      add((n.notes??[]).join(' '),2)
      for (const {node,file,symbol,tests} of files) if (node===n.id) {
        add([file,symbol,...tests].join(' '),2)
        for (const s of [symbol,file,file.split('/').at(-1)!,...tests]) {
          const token=s.toLowerCase()
          if (!token) continue
          // "start" inside "restart" must not force an unrelated function to the top.
          const at=q.indexOf(token)
          if (q===token || (token.length>=3 && at>=0 && !/[a-z0-9_]/.test(q[at-1]??'')
              && !/[a-z0-9_]/.test(q[at+token.length]??''))) exact=Math.max(exact,300)
        }
      }
      for (const t of vector.keys()) freq.set(t,(freq.get(t)??0)+1)
      const document=[n.label,path.map(x=>x.label).reverse().join(' ← '),...(n.notes??[])].join('。').slice(0,1800)
      return [{vector,exact,document,hit:{map:keyOf(b),node:n.id,base:b.revision,path:path.map(x=>x.label)}}]
    })
  })
  const scored=rows.map(({vector,exact,document,hit})=>{
    let score=exact
    for (const [t,w] of vector) {
      const single=t.length===1 && q.length>1
      score+=w*(single ? .14 : 1)*Math.log(1+rows.length/freq.get(t)!)
    }
    return {hit,score,exact,document}
  })
  return {scored,limit,q:clean(p.q)}
}
export function locate(boards:Board[],p:Record<string,unknown>) {
  if (p.mode!==undefined && p.mode!=='lexical') throw Error('向量与混合检索需通过工程主机 workspace.mjs 调用')
  const {scored,limit}=candidates(boards,p)
  const ranked=scored.filter(row=>row.score>0).sort((a,b)=>b.score-a.score)
  return {hits:ranked.slice(0,limit).map(r=>r.hit),limited:ranked.length>limit}
}
