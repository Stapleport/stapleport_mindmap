import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pack, splitFiles, unpack, workspaceBoards } from './src/core/board/workspace.ts'
import { descriptions, invoke } from './src/core/board/workspace-api.ts'

import { retrieve } from './server/search/retrieval.mjs'

export async function query(data,name,args={}) {
  const resolve=name==='map.resolve'
  if (resolve || (name==='map.locate' && args.mode!==undefined && args.mode!=='lexical')) {
    if (args.explain!==undefined && typeof args.explain!=='boolean') throw Error('explain 应为布尔值')
    const mode=resolve?'auto':args.mode
    const {results,stats}=await retrieve(data,args,[args.q],mode,resolve)
    if (mode!=='auto') return results[0]
    const {route,fallback,scope,reason,embedder,reranker,reranked}=stats[0]
    const trace={scope,reason,embedder,reranker:reranked?reranker:undefined,reranked}
    return {...results[0],route,...(fallback && {fallback}),...(args.explain && {trace})}
  }
  return invoke(data,name,args)
}

const json = value=>JSON.stringify(value,null,2)+'\n'
import { loadWorkspace } from './server/core/kernel.mjs'
export { loadWorkspace }
export function writeWorkspace(data,path) {
  unpack(data)
  const files = splitFiles(data)
  mkdirSync(path)
  mkdirSync(join(path,'maps'))
  for (const [name,value] of files) writeFileSync(join(path,name),json(value),{flag:'wx'})
}
const required = op=>op.startsWith('proposal.') ? ['map','node','base','before','title','text','why','example','basis']
  : op==='audit.submit'?['map','node','base','before','summary','basis']:['map.search','map.locate','map.resolve'].includes(op)?['q']:op.startsWith('node.')?['map','node']:[]
const tools = Object.entries(descriptions).map(([name,description])=>{
  const fields = [...new Set([...required(name),...(name==='workspace.list'?[]:name==='map.locate'?['map','node','limit','mode']:name==='map.resolve'?['map','node','limit','prefetch','explain']:name==='map.search'?['map']:['map','node'])])]
  return {name:name.replace('.','_'),description,inputSchema:{type:'object',additionalProperties:false,required:required(name),
    properties:Object.fromEntries(fields.map(f=>[f,
      f==='prefetch'?{type:'string',enum:['auto','off','related']}:f==='explain'?{type:'boolean'}:
      f==='mode'?{type:'string',enum:['lexical','vector','hybrid','adaptive','auto']}:{type:f==='base'||f==='limit'?'integer':'string'}]))}}
})
export async function respond(req,call) {
  if (!req || req.jsonrpc!=='2.0' || !('id' in req)) return
  const reply = {jsonrpc:'2.0',id:req.id}
  const {method,params} = req
  if (method==='initialize') return {...reply,result:{protocolVersion:['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(params?.protocolVersion)?params.protocolVersion:'2025-06-18',
    capabilities:{tools:{}},serverInfo:{name:'mindmap-workspace',version:'1.0.0'}}}
  if (method==='ping') return {...reply,result:{}}
  if (method==='tools/list') return {...reply,result:{tools}}
  if (method!=='tools/call') return {...reply,error:{code:-32601,message:'Unknown method'}}
  try {
    if (!tools.some(t=>t.name===params?.name)) throw Error('未知工具')
    const value = await call(params.name.replace('_','.'),params.arguments??{})
    return {...reply,result:{content:[{type:'text',text:JSON.stringify(value)}]}}
  } catch(e) { return {...reply,result:{isError:true,content:[{type:'text',text:e.message}]}} }
}
export function httpApi(call,token) {
  if (!token || token.length<24) throw Error('请通过 MINDMAP_TOKEN 提供至少 24 字符的随机令牌')
  return createServer(async (req,res)=>{
    res.setHeader('Content-Type','application/json')
    res.setHeader('Cache-Control','no-store')
    if (req.headers.origin || req.headers.host!=='127.0.0.1:'+req.socket.localPort ||
      req.headers.authorization!=='Bearer '+token) return res.writeHead(403).end('{}')
    if (req.method!=='POST' || req.url!=='/call') return res.writeHead(404).end('{}')
    try {
      let body = ''
      for await (const chunk of req.setEncoding('utf8')) {
        body+=chunk
        if (body.length>32000) return res.writeHead(413).end('{}')
      }
      const {op,args} = JSON.parse(body)
      res.end(json(await call(op,args)))
    } catch(e) { res.writeHead(400).end(json({error:e.message})) }
  })
}
async function main([path,op,value]) {
  if (!path || !op) return console.log('node workspace.mjs <workspace.json 或工程目录> <操作> [JSON]\n'+json({...descriptions,init:'在新目录生成 V2 示例',pack:'目录转工程包',unpack:'工程包展开到指定的新目录',mcp:'stdio',serve:'127.0.0.1 随机端口'}))
  if (op==='init') {
    const boards = workspaceBoards()
    return writeWorkspace(pack(boards,boards[0]),path)
  }
  const call = async (name,args)=>query(await loadWorkspace(path),name,args)
  if (op==='mcp') {
    for await (const line of createInterface({input:process.stdin})) {
      try {
        const result = await respond(JSON.parse(line),call)
        if (result) console.log(JSON.stringify(result))
      } catch { console.log('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}') }
    }
    return
  }
  if (op==='serve') {
    const server = httpApi(call,process.env.MINDMAP_TOKEN)
    return server.listen(0,'127.0.0.1',()=>console.error('http://127.0.0.1:'+server.address().port+'/call'))
  }
  if (op==='unpack') return writeWorkspace(await loadWorkspace(path),value)
  if (op==='pack') {
    const data = await loadWorkspace(path)
    unpack(data)
    return process.stdout.write(json(data))
  }
  process.stdout.write(json(await call(op,value?JSON.parse(value):{})))
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
