import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { invoke } from '../src/core/board/workspace-api.ts'
import { unpack, keyOf } from '../src/core/board/workspace.ts'
import { modelProfile, selectProfile } from '../server/search/retrieval.mjs'
import { createEngine, readQuestions, tokenCounts } from './engine.mjs'

const [root,primary,extra]=process.argv.slice(2)
if (root && !primary) throw Error('用法为 node benchmark/profiles.mjs [文档目录 主问题集 [附加问题集]]')
const dynamic=!process.env.MINDMAP_EMBEDDER && !process.env.MINDMAP_RERANKER
const config=dynamic?{policy:'dynamic'}:modelProfile()
const start=performance.now()
const {corpus,data,search,byId}=await createEngine(root)
const loadMs=Math.round(performance.now()-start)
const coverage=corpus?.stats??{nodes:unpack(data).find(b=>keyOf(b)==='v2').items.length}
const sets=corpus?{docs:primary,...extra?{extra}:{}}:{fresh:new URL('fresh.json',import.meta.url),blind:new URL('blind.json',import.meta.url)}
const tests=Object.entries(sets).flatMap(([set,file])=>readQuestions(file).map(([q,target])=>{
  const answers=[target].flat()
  for (const node of answers) {
    if (corpus && !byId.has(node)) throw Error('语料缺少题目目标')
    if (!corpus) invoke(data,'node.context',{map:'v2',node})
  }
  return {set,q,answers}
}))
const fingerprint=createHash('sha256').update(JSON.stringify([corpus?.rows??data,tests])).digest('hex').slice(0,16)

function rss() {
  if (process.platform!=='linux') return null
  const children=readFileSync('/proc/self/task/'+process.pid+'/children','utf8').trim().split(/\s+/).filter(Boolean)
  return [process.pid,...children].reduce((total,pid)=>{
    const kb=readFileSync('/proc/'+pid+'/status','utf8').match(/^VmRSS:\s*(\d+)/m)
    if (!kb) throw Error('无法读取进程 RSS')
    return total+Number(kb[1])/1024
  },0)
}
let peak=0
function sample() { peak=Math.max(peak,rss()??0) }
const timer=setInterval(sample,20)
timer.unref()
function check(stats) {
  if (!stats || stats.fallback || stats.route==='fallback') throw Error('出现回退，请检查所选模型')
  if (!dynamic && stats.embedMs!==undefined && (stats.embedder!==config.embedder || stats.reranker!==config.reranker))
    throw Error('工作进程与指定的模型不符')
}
const warm=performance.now()
const warmups=new Map()
for (const q of ['查找节点','修改多窗口会影响哪些功能']) {
  const {embedder,reranker}=selectProfile({q,scored:[{score:1}]})
  warmups.set(embedder+'/'+reranker,{embedder,reranker})
}
const init=[]
for (const {embedder,reranker} of warmups.values()) {
  if (dynamic) {
    process.env.MINDMAP_EMBEDDER=embedder
    process.env.MINDMAP_RERANKER=reranker
  }
  try {
    const {stats}=await search('修改多窗口会影响哪些功能','adaptive')
    check(stats)
    if (!stats.reranked || stats.embedder!==embedder || stats.reranker!==reranker) throw Error('指定模型未就绪')
    init.push({embedder,reranker,encoded:stats.encoded,paths:stats.paths,dimensions:stats.dimensions})
  } finally {
    if (dynamic) {
      delete process.env.MINDMAP_EMBEDDER
      delete process.env.MINDMAP_RERANKER
    }
  }
}
const initialMs=Math.round(performance.now()-warm)
const reports=[]
for (const mode of dynamic?['auto']:['auto','adaptive']) {
  const rows=[]
  for (const {set,q,answers} of tests) {
    const t=performance.now()
    const {result,stats}=await search(q,mode,undefined,mode==='auto')
    const ms=performance.now()-t
    sample()
    check(stats)
    if (stats.encoded) throw Error('热测期间意外重建索引')
    const position=result.hits.slice(0,3).findIndex(h=>answers.includes(h.node))+1
    rows.push({set,position,ms,stats,extra:result.evidence?.prefetched?.length??0,payload:JSON.stringify(result)})
  }
  reports.push({mode,peakMiB:peak?Math.round(peak):null,rows})
  peak=0
}
clearInterval(timer)
const quantile=(arr,p)=>[...arr].sort((a,b)=>a-b)[Math.ceil(p*arr.length)-1]
function summarize(rows) {
  const ms=rows.map(r=>r.ms)
  const mean=fn=>+(rows.reduce((n,r)=>n+fn(r),0)/rows.length).toFixed(1)
  const hits=list=>[list.filter(r=>r.position===1).length,list.filter(r=>r.position>0).length,list.length]
  const stages={}
  for (const field of ['embedMs','matchMs','rerankMs']) {
    const times=rows.map(r=>r.stats[field]).filter(Number.isFinite)
    if (times.length) stages[field]={n:times.length,p50:quantile(times,.5)}
  }
  const routes={},profiles={}
  const narrowed=rows.filter(r=>r.stats.scope)
  for (const {stats:s} of rows) if (s.embedder) {
    const name=s.embedder+'/'+(s.reranked?s.reranker:'skip')
    profiles[name]=(profiles[name]??0)+1
  }
  const scope=narrowed.length?Object.fromEntries(['before','after'].map(field=>[field,
    +(narrowed.reduce((n,r)=>n+r.stats.scope[field],0)/narrowed.length).toFixed(1)])):null
  for (const {stats} of rows) routes[stats.route]=(routes[stats.route]??0)+1
  return {hits:hits(rows),sets:Object.fromEntries(Object.keys(sets).map(set=>[set,hits(rows.filter(r=>r.set===set))])),
    tokens:mean(r=>r.tokens),p50:+quantile(ms,.5).toFixed(1),p95:+quantile(ms,.95).toFixed(1),mean:mean(r=>r.ms),stages,routes,profiles,scope,prefetched:rows.filter(r=>r.extra).length}
}
const counts=tokenCounts(reports.flatMap(r=>r.rows.map(row=>row.payload)))
for (const {mode,rows,peakMiB} of reports) {
  rows.forEach(r=>{r.tokens=counts.shift()})
  console.log(JSON.stringify({target:corpus?'docs':'V2',fingerprint,coverage,...config,mode,loadMs,initialMs,
    init,peakMiB,...summarize(rows)}))
}
