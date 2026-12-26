import { sampleWorkspace, readQuestions, tokenCounts } from './engine.mjs'
import { invoke } from '../src/core/board/workspace-api.ts'
import { retrieve } from '../server/search/retrieval.mjs'

const data=sampleWorkspace()
const rows=['known','blind'].flatMap(set=>readQuestions(new URL(set+'.json',import.meta.url)).map(([q,node,type])=>({set,q,node,type})))
const queries=rows.map(r=>r.q)
const params={map:'v2',limit:3}
const lengths=new Map()
function measure(value) {
  const text=JSON.stringify(value)
  if (!lengths.has(text)) lengths.set(text,lengths.size)
  return lengths.get(text)
}
const whole=measure(data.maps.find(m=>m.id===params.map))
const report=[]
for (const mode of ['lexical','vector','hybrid']) {
  const start=performance.now()
  const {results,stats}=mode==='lexical'
    ? {results:queries.map(q=>invoke(data,'map.locate',{...params,q}))}
    : await retrieve(data,params,queries,mode)
  console.log(mode,Math.round(performance.now()-start)+' ms',stats??'')
  results.forEach((result,i)=>{
    const r=rows[i]
    const rank=result.hits.findIndex(h=>h.node===r.node)+1
    const context=result.hits.slice(0,rank||3).map(({map,node})=>measure(invoke(data,'node.context',{map,node})))
    report.push({...r,mode,rank,list:measure(result),context,ids:result.hits.map(h=>h.node)})
  })
}
const counts=tokenCounts([...lengths.keys()])
console.log('v2 map tokens',counts[whole])
const summary=[]
for (const group of ['known','blind',...new Set(rows.filter(r=>r.set==='blind').map(r=>r.type)),'all']) {
  for (const mode of ['lexical','vector','hybrid']) {
    const set=report.filter(r=>r.mode===mode && (group==='all'||r.set===group||(r.set==='blind'&&r.type===group)))
    const mean=f=>Math.round(set.reduce((a,r)=>a+f(r),0)/set.length)
    summary.push({group,mode,n:set.length,top1:set.filter(r=>r.rank===1).length,top3:set.filter(r=>r.rank).length,
      paths:mean(r=>counts[r.list]),first:mean(r=>counts[r.list]+(counts[r.context[0]]??0)),
      verify:mean(r=>counts[r.list]+r.context.reduce((sum,k)=>sum+counts[k],0))})
  }
}
console.table(summary)
if (process.argv.includes('--details')) for (const r of report) console.log(r.set,r.mode,r.node,r.rank,r.ids.join(','))
