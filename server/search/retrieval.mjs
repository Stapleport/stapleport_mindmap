import { narrow } from './layers.mjs'
import { evidence } from './evidence.mjs'
import { adaptive, describe, isImpact } from './adaptive.mjs'
import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { unpack } from '../../src/core/board/workspace.ts'
import { candidates } from '../../src/core/board/locate.ts'

const home=()=>resolve(process.env.MINDMAP_VECTOR_HOME || join(homedir(),'.cache','mindmap-vectors-v1'))
export function interpreter() {
  return join(home(),
    'venv',process.platform==='win32'?'Scripts/python.exe':'bin/python')
}

// Keep models warm for bursts from a workbench/MCP connection. Never keep the CLI alive.
class Unavailable extends Error {}
const workers=new Map()
export function modelProfile(env=process.env) {
  const embedder=env.MINDMAP_EMBEDDER||'small', reranker=env.MINDMAP_RERANKER||'base'
  if (!['small','m3'].includes(embedder)) throw Error('MINDMAP_EMBEDDER 应为 small 或 m3')
  if (!['base','light'].includes(reranker)) throw Error('MINDMAP_RERANKER 应为 base 或 light')
  return {embedder,reranker}
}
// A host can pin a complete pair (omitted member keeps its previous default).
// Unpinned hosts use at most two pairs, never a model name or path from the query.
function installed(folder) {
  return ['tokenizer.json','model_quantized.onnx'].every(file=>existsSync(join(home(),folder,file)))
}
export function selectProfile({q,scored},env=process.env,has=installed) {
  if (env.MINDMAP_EMBEDDER || env.MINDMAP_RERANKER) return {...modelProfile(env),reason:'pinned'}
  let first=0,second=0
  for (const {score} of scored) {
    if (score>first) { second=first; first=score }
    else if (score>second) second=score
  }
  const reason=isImpact(q)?'impact':!first || second>=first*.8?'ambiguous':'clear'
  const deep=reason!=='clear'
  const embedder=(deep || !has('')) && has('m3')?'m3':'small'
  const reranker=(deep || !has('rerank')) && has('light')?'light':'base'
  return {embedder,reranker,reason}
}

export function infer(input,{embedder,reranker}=modelProfile()) {
  const bin=interpreter()
  const key=JSON.stringify([bin,embedder,reranker])
  if (!workers.has(key)) workers.set(key,startWorker(bin,key,embedder,reranker))
  return workers.get(key).send(input)
}
function startWorker(bin,key,embedder,reranker) {
  const script=typeof __VECTOR_WORKER__==='string'?__VECTOR_WORKER__:readFileSync(new URL('./vectors.py',import.meta.url),'utf8')
  const proc=spawn(bin,['-I','-X','utf8','-c',script],{stdio:['pipe','pipe','ignore'],windowsHide:true,
    env:{...process.env,MINDMAP_EMBEDDER:embedder,MINDMAP_RERANKER:reranker}})
  const queue=[]
  const handles=[proc,proc.stdin,proc.stdout]
  let idle
  const install='install.py'+(embedder==='m3'?' --m3':'')+(reranker==='light'?' --light':' --rerank')
  const failed=()=>new Unavailable('本地检索失败，请检查模型目录或运行 python3 '+install+'（源码版脚本在 server/search/），也可指定 mode=lexical')
  function stop() {
    if (workers.get(key)===client) workers.delete(key)
    clearTimeout(idle)
    for (const job of queue.splice(0)) {
      clearTimeout(job.timer)
      job.reject(failed())
    }
    proc.kill()
  }
  const client={key,send(input) {
    clearTimeout(idle)
    handles.forEach(h=>h.ref())
    return new Promise((resolve,reject)=>{
      queue.push({resolve,reject,timer:setTimeout(stop,120000)})
      proc.stdin.write(JSON.stringify(input)+'\n')
    })
  }}
  proc.once('error',stop)
  proc.once('exit',stop)
  proc.stdin.on('error',stop)
  proc.stdout.on('error',stop)
  createInterface({input:proc.stdout}).on('line',line=>{
    // A cold model may take minutes to build a new index. Only a committed
    // batch extends the inactivity deadline, including for queued requests.
    if (line==='progress') {
      for (const job of queue) job.timer.refresh()
      return
    }
    const job=queue.shift()
    if (!job) return
    clearTimeout(job.timer)
    try {
      const result=JSON.parse(line)
      if (result.error) throw failed()
      job.resolve(result)
    } catch { job.reject(failed()) }
    if (!queue.length) {
      handles.forEach(h=>h.unref())
      idle=setTimeout(stop,60000).unref()
    }
  })
  return client
}
// Identifiers and full labels win. Fuse the two rank lists without comparing their raw scales.
export function rank({scored,limit},scores,mode) {
  const sparse=scored.filter(r=>r.score>0).sort((a,b)=>b.score-a.score)
  const ranks=new Map(sparse.map((r,i)=>[r,i]))
  const dense=scored.map((r,i)=>({r,value:scores[i]})).sort((a,b)=>b.value-a.value)
  const sorted=mode==='vector'?dense:dense.map(({r},i)=>({
    r,value:(r.exact>=300?r.exact:0)+1/(5+i)+(ranks.has(r)?0.65/(5+ranks.get(r)):0)
  })).sort((a,b)=>b.value-a.value)
  return {hits:sorted.slice(0,limit).map(x=>x.r.hit),limited:sorted.length>limit}
}

// Narrow the expensive inference step only. Evidence and lexical recovery use
// the full caller-authorized snapshot, never the reduced ranking graph.
export async function routed(batch,rows,{agreement=true,busy=false}={}) {
  const selection=narrow(batch,rows)
  let profile
  function run(input) {
    if (busy || process.env.MINDMAP_DISABLE_VECTORS==='1' || !existsSync(interpreter())) throw new Unavailable()
    profile??=selectProfile(batch)
    return infer(input,profile)
  }
  const out=await adaptive(selection.batch,selection.rows,run,agreement)
  out.stats.scope=selection.scope
  if (profile) out.stats.reason=profile.reason
  return out
}

let running=0
export async function retrieve(data,args,queries,mode,withEvidence=false) {
  const automatic=mode==='auto'
  if (args.prefetch!==undefined && (!withEvidence || !['auto','off','related'].includes(args.prefetch)))
    throw Error('prefetch 仅用于 map.resolve，可选 auto、off、related')
  if (!automatic && !['vector','hybrid','adaptive'].includes(mode)) throw Error('mode 应为 lexical、vector、hybrid、adaptive 或 auto')
  const boards=unpack(data)
  const batches=queries.map(q=>candidates(boards,{...args,q}))
  const docs=batches[0].scored.map(r=>r.document)
  if (!docs.length || docs.length>20000) throw Error('请用 map 或 node 缩小检索范围')
  const busy=running>=2
  if (busy && !automatic) throw Error("向量检索繁忙，请稍后再试")
  running++
  try {
    if (mode==='adaptive' || automatic) {
      const rows=describe(boards,batches[0].scored)
      const results=[],stats=[]
      for (const batch of batches) {
        let output
        try {
          output=automatic?await routed(batch,rows,{busy}):await adaptive(batch,rows,infer)
        } catch(e) {
          if (!automatic || !(e instanceof Unavailable)) throw e
          const ranked=batch.scored.filter(r=>r.score>0).sort((a,b)=>b.score-a.score)
          output={result:{hits:ranked.slice(0,batch.limit).map(x=>x.hit),limited:ranked.length>batch.limit},
            stats:{route:'lexical',fallback:busy?'busy':'model-unavailable'}}
        }
        if (withEvidence) output.result.evidence=evidence(boards,{...batch,maps:data.maps},output.result.hits[0],args.prefetch)
        results.push(output.result)
        stats.push(output.stats)
      }
      return {results,stats}
    }
    const {scores,...stats}=await infer({docs,queries:batches.map(b=>b.q)})
    return {results:batches.map((b,i)=>rank(b,scores[i],mode)),stats}
  } finally { running-- }
}
