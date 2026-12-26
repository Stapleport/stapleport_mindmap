import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { connect, ConnectionError, projectOrigin, permitted, projectRequest } from './connection.mjs'

test('本机连接默认关闭，只有显式允许后才校验端口', async () => {
  const attempt=(port,allow)=>connect({mode:'local',port},new AbortController().signal,assert.fail,allow)
  await assert.rejects(attempt(8745),/--allow-local/)
  for (const port of [0,65536,-5,'8000.1','8080 ','08745',[8745]])
    await assert.rejects(attempt(port,true),/端口/)
})

test('工作台限制站点、读写接口和页面跳转', () => {
  const origin = 'http://127.0.0.1:8745'
  const allowed = (url, type='mainFrame', method='GET') => permitted(url,origin,method,type)
  assert.ok(allowed(origin+'/desk.html?board=v2'))
  assert.ok(allowed(origin+'/assets/a.js','script'))
  assert.ok(allowed(origin+'/api/workspace','xhr','POST'))
  for (const url of ['https://example.org/','file:///etc/',origin+'/assets/a.js',origin+'/api/workspace',
    origin+'@other.test/', 'http://127.0.0.1:8746/', 'javascript:void(0)', 'blob:'+origin+'/a']) assert.ok(!allowed(url))
  assert.ok(!allowed(origin+'/desk.html','subFrame'))
  assert.ok(!allowed(origin+'/api/workspace','xhr'))
  assert.ok(!allowed(origin+'/assets/a.js','script','POST'))
})

function probe(t, html) {
  const server = createServer((_,res) => res.end(html))
  t.after(()=>server.close())
  return server
}
const page = '<head><meta name="mindmap-service" content="8745"></head>'

test('本机服务允许端口重映射，普通页面拒绝连接', async t => {
  for (const valid of [true,false]) {
    const server = probe(t,valid ? page : '<html></html>')
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const {port} = server.address()
    const attempt = connect({mode:'local',port},new AbortController().signal,assert.fail,true)
    if (valid) assert.equal((await attempt).url,'http://127.0.0.1:'+port+'/desk.html')
    else await assert.rejects(attempt,ConnectionError)
  }
})

test('SSH 工作台仅开放本会话的页面、静态资源和工程操作', async () => {
  const url=projectOrigin+'/api/workspace'
  for (const other of ['http://127.0.0.1:8745','https://example.org','mindmap://other','mindmap://u@project','mindmap://project:5'])
    assert.equal(permitted(other+'/desk.html',projectOrigin,'GET','mainFrame'),false)
  assert.ok(permitted(projectOrigin+'/desk.html',projectOrigin,'GET','mainFrame'))
  assert.equal(permitted(url,projectOrigin,'GET','xhr'),false)
  assert.equal(permitted(url,projectOrigin,'POST','subFrame'),false)
  const req=new Request(url,{method:'POST',body:JSON.stringify({op:'read',args:'v2'})})
  const response=await projectRequest(req,async(op,args)=>({status:200,data:{op,args}}))
  assert.deepEqual(await response.json(),{op:'read',args:'v2'})
  assert.equal((await projectRequest(new Request(projectOrigin+'/desktop/main.mjs'),assert.fail)).status,403)
})
