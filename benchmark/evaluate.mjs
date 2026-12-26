import { unpack, keyOf } from '../src/core/board/workspace.ts'
import { createInterface } from 'node:readline'
import { respond, query } from '../workspace.mjs'
import { invoke } from '../src/core/board/workspace-api.ts'
import { createEngine, readQuestions, tokenCounts } from './engine.mjs'

const args=process.argv.slice(2)
const usage=[
  'node benchmark/evaluate.mjs [文档目录] --query 问题 [模式]',
  'node benchmark/evaluate.mjs [文档目录] --stdio',
  'node benchmark/evaluate.mjs [文档目录 题集.json [附加题集.json]] [--auto]',
  'node benchmark/evaluate.mjs --mcp',
  '不指定目录时使用内置示例。指定目录时只索引其中的 .md 和 .markdown 文档。',
  '默认模式为 auto，也可选 lexical、hybrid、adaptive。文档目录另支持 passages 和 navigation。'
].join('\n')
if (args.length===1 && ['--help','-h'].includes(args[0])) {
  console.log(usage)
  process.exit(0)
}
const mcpOnly=args.length===1 && args[0]==='--mcp'
if (mcpOnly) args.pop()
const autoOnly=args[0]==='--auto' || (args.at(-1)==='--auto' && !args.includes('--query'))
if (autoOnly) args.splice(args.indexOf('--auto'),1)
if (args[0]==='--query'||args[0]==='--stdio') args.unshift(undefined)
const [root,questions,question,queryMode]=args
if (root?.startsWith('--') || (root!==undefined && !questions) ||
    (questions==='--query' ? !question || args.length>4 :
      questions==='--stdio' ? args.length!==2 : questions?.startsWith('--') || args.length>3)) throw Error(usage)
const start=performance.now()
const {data,corpus,byId,search}=await createEngine(root)
console.error('loadMs',Math.round(performance.now()-start),corpus?.stats??{nodes:unpack(data).find(m=>keyOf(m)==='v2').items.length})
async function locate(q,mode='auto') {
  if (!['auto','adaptive','lexical','hybrid',...corpus?['navigation','passages']:[]].includes(mode)) throw Error('未知模式')
  if (typeof q!=='string'||!q.trim()||q.length>1024) throw Error('请提供 1 到 1024 字的问题')
  return (await search(q.trim(),mode,undefined,mode==='auto')).result
}
async function compareTools() {
  const handle=(op,args)=>query(data,op,args)
  let id=0
  const payloads=[]
  async function call(name,args) {
    const {result}=await respond({id:++id,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}},handle)
    if (!result || result.isError) throw Error('MCP 调用失败 '+name)
    const text=result.content[0].text
    payloads.push(text)
    return JSON.parse(text)
  }
  async function ask(q,mode) {
    const start=performance.now(), index=payloads.length
    const args={map:'v2',q}
    const value=mode==='resolve'?await call('map_resolve',args):await call('map_locate',{...args,mode})
    const node=value.hits[0]?.node
    if (node && mode!=='resolve') await call('node_context',{map:'v2',node})
    if (mode==='resolve' && value.fallback) throw Error('请先安装向量和重排模型')
    return {node,ms:performance.now()-start,from:index,to:payloads.length,files:!!value.evidence?.bindings?.length}
  }
  const reports=[]
  const modes=['lexical','adaptive','auto','resolve']
  await ask('修改多窗口会影响哪些功能','resolve')
  for (const set of ['fresh','blind']) {
    const tests=readQuestions(new URL(set+'.json',import.meta.url))
    for (const [i,[q,target]] of tests.entries()) {
      const offset=i%modes.length
      for (const mode of [...modes.slice(offset),...modes.slice(0,offset)]) {
        const row=await ask(q,mode)
        reports.push({...row,mode,set,first:[target].flat().includes(row.node)})
      }
    }
  }
  const tokens=tokenCounts(payloads)
  for (const set of ['fresh','blind']) for (const mode of modes) {
    const rows=reports.filter(r=>r.set===set&&r.mode===mode).sort((a,b)=>a.ms-b.ms)
    const avg=fn=>+(rows.reduce((n,row)=>n+fn(row),0)/rows.length).toFixed(1)
    const p=n=>+rows[Math.ceil(n*rows.length)-1].ms.toFixed(1)
    console.log(JSON.stringify({set,mode,n:rows.length,first:rows.filter(r=>r.first).length,
      calls:avg(r=>r.to-r.from),tokens:avg(r=>tokens.slice(r.from,r.to).reduce((a,b)=>a+b,0)),p50:p(.5),p95:p(.95),
      ...(mode==='resolve'?{withFiles:rows.filter(r=>r.files).length}:{})}))
  }
}
if (mcpOnly) {
  await compareTools()
} else if (questions==='--query') {
  console.log(JSON.stringify(await locate(question,queryMode)))
} else if (questions==='--stdio') {
  for await (const line of createInterface({input:process.stdin})) {
    try {
      const {q,mode}=JSON.parse(line)
      console.log(JSON.stringify(await locate(q,mode)))
    } catch { console.log(JSON.stringify({error:'请检查 JSON 的 q、mode 和本机检索依赖'})) }
  }
} else {
  const sets=corpus?{docs:questions,...question?{extra:question}:{}}:{fresh:new URL('fresh.json',import.meta.url),previous:new URL('blind.json',import.meta.url)}
  const terms=new Map()
  function measure(value) {
    const text=typeof value==='string'?value:JSON.stringify(value)
    if (!terms.has(text)) terms.set(text,terms.size)
    return terms.get(text)
  }
  const modes=autoOnly?['auto']:[...corpus?['navigation','passages']:[],'lexical','hybrid','adaptive']
  const reports=[]
  for (const [set,file] of Object.entries(sets)) {
    const tests=readQuestions(file)
    const targets=byId
    for (const [,answer] of tests) for (const id of [answer].flat()) {
      if (corpus && !targets.has(id)) throw Error('语料缺少目标 '+id)
      if (!corpus) invoke(data,'node.context',{map:'v2',node:id})
    }
    for (const mode of modes) {
      const warm=performance.now()
      const init=await search(mode==='auto'?'修改多窗口会影响哪些功能':'如何连接远程工程并检查版本',mode)
      console.log(set,mode,'initialMs',Math.round(performance.now()-warm),init.stats??'')
      for (const [q,answer,category] of tests) {
        const now=performance.now()
        const {result,reads=[],stats}=await search(q,mode)
        const ms=performance.now()-now
        const ids=result.hits.map(h=>h.node)
        const position=ids.findIndex(id=>[answer].flat().includes(id))+1
        const context=result.hits.slice(0,position||3).map(({map,node})=>measure(corpus?
          corpus.rows[byId.get(node)].excerpt:invoke(data,'node.context',{map,node})))
        if (mode==='adaptive' && stats.route!=='exact' && !stats.reranked) throw Error('请先安装 --rerank')
        const paths=corpus && mode==='auto'?{hits:result.hits.map(({node,path})=>({node,path}))}:result
        if (mode==='auto' && (stats?.fallback || stats?.route==='fallback')) throw Error('评测遇到回退，请检查本机模型')
        reports.push({set,mode,category,position,ms,context,list:measure(paths),payload:measure(result),reads:reads.map(measure),route:stats?.route,stats})
      }
    }
  }
  const counts=tokenCounts([...terms.keys()])
  for (const set of Object.keys(sets)) for (const mode of modes) {
    const rows=reports.filter(r=>r.set===set&&r.mode===mode).sort((a,b)=>a.ms-b.ms)
    const avg=fn=>Math.round(rows.reduce((n,r)=>n+fn(r),0)/rows.length)
    const p=n=>+rows[Math.ceil(n*rows.length)-1].ms.toFixed(1)
    const sum=ids=>ids.reduce((n,i)=>n+counts[i],0)
    const list=r=>counts[r.list]+sum(r.reads)
    const stages={}
    for (const key of ['embedMs','matchMs','rerankMs']) {
      const values=rows.map(r=>r.stats?.[key]).filter(Number.isFinite).sort((a,b)=>a-b)
      if (values.length) stages[key]={n:values.length,p50:values[Math.ceil(values.length/2)-1]}
    }
    console.log(JSON.stringify({set,mode,n:rows.length,first:rows.filter(r=>r.position===1).length,top3:rows.filter(r=>r.position).length,
      list:avg(list),verify:avg(r=>list(r)+sum(r.context)),...(corpus&&mode==='auto'?{payload:avg(r=>counts[r.payload])}:{}),
      p50:p(.5),p95:p(.95),stages,routes:Object.fromEntries([...new Set(rows.map(r=>r.route).filter(Boolean))].map(k=>[k,rows.filter(r=>r.route===k).length]))}))
  }
}
