import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { openProject, commitProject, loadWorkspace } from '../server/core/kernel.mjs'
import { createWorkbench } from '../server/web.mjs'
import { forwardArgs } from '../server/tunnel.mjs'
import { respond, writeWorkspace } from '../workspace.mjs'
import { pack, workspaceBoards } from '../src/core/board/workspace.ts'
import { reviewPacket, invoke } from '../src/core/board/workspace-api.ts'
import { Conflict } from '../src/core/board/desk-store.ts'

function fixture(t,custom=false) {
  const dir=mkdtempSync(join(tmpdir(),'workbench-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'.mindmap')
  const boards=workspaceBoards()
  const data=pack(boards,boards[0])
  if (custom) data.id='custom'
  writeWorkspace(data,path)
  return path
}
const edit=(text='服务端备注')=>({board:'v2',target:'service',base:0,token:crypto.randomUUID(),reason:'核对',change:{action:'讨论',text}})
test('共享版本重开保留记录，重试只写一次，CLI 和 MCP 即时取材，提案核对基准',async t=>{
  const path=fixture(t)
  const request=edit()
  const {boards}=await openProject(path)
  assert.equal(boards.length,9)
  const current=await commitProject(path,request)
  assert.equal((await commitProject(path,request)).revision,1)
  assert.equal((await openProject(path)).boards.find(b=>b.id==='v2').log.length,1)
  await assert.rejects(commitProject(path,edit('旧稿')),Conflict)
  const args={map:'v2',node:'service'}
  const cli=JSON.parse(execFileSync(process.execPath,['workspace.mjs',path,'node.context',JSON.stringify(args)]))
  assert.deepEqual(cli.notes,['服务端备注'])
  assert.equal(cli.base,1)
  const call=async(op,args)=>invoke(await loadWorkspace(path),op,args)
  const rpc=await respond({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'node_context',arguments:args}},call)
  assert.deepEqual(JSON.parse(rpc.result.content[0].text),cli)
  const packet=await call('proposal.create',{...args,base:1,before:cli.label,title:'缩短标题',text:'共享工程内核',why:'明确共享',example:'从 SSH 进入',basis:'核对读取记录'})
  const change=reviewPacket(current,packet)
  assert.equal(change.action,'提案')
  assert.equal((await call('node.read',args)).label,cli.label)
  const next=await commitProject(path,{...edit(),base:1,change})
  assert.throws(()=>reviewPacket(next,packet),/重新取材/)
  assert.equal((await call('node.read',args)).pending,true)
})
test('工程包独立身份、变动底稿及符号链接保护',async t=>{
  const path=fixture(t,true)
  const id=(await openProject(path)).boards.find(b=>b.space.key==='v2').id
  assert.notEqual(id,'v2')
  await commitProject(path,{...edit(),board:id})
  const file=join(path,'workspace.json')
  const meta=JSON.parse(readFileSync(file))
  writeFileSync(file,JSON.stringify({...meta,id:'other'}))
  await assert.rejects(loadWorkspace(path),/底稿已变/)
  await assert.rejects(commitProject(path,{...edit(),board:id,base:1}),/底稿已变/)
  const copy=fixture(t)
  symlinkSync(file,join(copy,'.live.json'))
  await assert.rejects(openProject(copy),/普通文件/)
})
test('工作台只提供构建资源和授权工程操作，拦截跨站、未知动作和过期写入',async t=>{
  const path=fixture(t)
  writeFileSync(join(path,'desk.html'),'<head></head>')
  mkdirSync(join(path,'assets'))
  writeFileSync(join(path,'assets','0123456789abcdef-install.py'),'installer')
  writeFileSync(join(path,'assets','private.py'),'private')
  const token=crypto.randomUUID()
  const server=createWorkbench(path,token,path).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const request=(op,args,headers={})=>fetch(url+'/api/workspace',{method:'POST',headers:{Authorization:'Bearer '+token,Origin:url,...headers},body:JSON.stringify({op,args})})
  assert.match(await (await fetch(url)).text(),/mindmap-service/)
  assert.equal(await (await fetch(url+'/assets/0123456789abcdef-install.py')).text(),'installer')
  assert.equal((await fetch(url+'/assets/private.py')).status,404)
  assert.equal((await fetch(url+'/workspace.json')).status,404)
  assert.equal((await request('list',null,{Authorization:''})).status,401)
  assert.equal((await request('list',null,{Origin:'https://invalid.example'})).status,403)
  assert.equal((await (await request('head')).json()).root,'home')
  assert.equal((await request('map.locate',{q:'service'},{Authorization:''})).status,401)
  const located=await (await request('map.locate',{q:'service',map:'v2',limit:1})).json()
  assert.equal(located.hits[0].node,'service')
  assert.equal((await request('map.resolve',{q:'service'},{Authorization:''})).status,401)
  const resolved=await (await request('map.resolve',{q:'service',map:'v2'})).json()
  assert.equal(resolved.route,'exact')
  assert.equal(resolved.hits[0].node,'service')
  assert.ok(resolved.evidence.children.length>0)
  assert.equal((await request('commit',{...edit(),change:{action:'未知'}})).status,400)
  assert.equal((await request('commit',edit())).status,200)
  const res=await request('commit',edit())
  assert.equal(res.status,409)
  assert.equal((await res.json()).latest.revision,1)
})
test('智能检索给首次建索引留出时间，写入仍使用原超时',async t=>{
  const timeouts=[]
  t.mock.method(AbortSignal,'timeout',ms=>{timeouts.push(ms);return AbortSignal.abort()})
  t.mock.method(globalThis,'fetch',async()=>{throw Error('aborted')})
  globalThis.location=new URL('http://127.0.0.1:8745/')
  globalThis.document={querySelector:()=>({})}
  t.after(()=>{delete globalThis.document;delete globalThis.location})
  // Load the browser context separately from the server imports above.
  const {request}=await import('../src/core/board/remote.ts?timeout')
  for (const op of ['map.locate','map.resolve']) await assert.rejects(request(op,{},'test'),/智能检索超时/)
  await assert.rejects(request('commit',{},'test'),/工程连接中断/)
  assert.deepEqual(timeouts,[600000,600000,12000])
})
test('SSH 只转发本机到远程回环地址，拒绝参数注入和错误端口',()=>{
  assert.deepEqual(forwardArgs('work-host',18745,8745).slice(-3),['-L','127.0.0.1:18745:127.0.0.1:8745','work-host'])
  for (const host of ['-R','foo bar','user@','']) assert.throws(()=>forwardArgs(host))
  for (const port of ['0','-1','123:456','65536']) assert.throws(()=>forwardArgs('work-host',port))
})

test('启动本机 HTTP 服务需要显式 --local', () => {
  for (const args of [[],['.mindmap','8745']])
    assert.throws(()=>execFileSync(process.execPath,['server/web.mjs',...args],{stdio:'pipe',timeout:5000}),/--local/)
})
