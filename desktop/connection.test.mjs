import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { connect, ConnectionError, target, permitted, sshArgs } from './connection.mjs'

test('端口、主机别名及 SSH 选项受限', () => {
  for (const host of ['-OPTIONS', 'x;cmd', 'x\ny', '', null, ['host'], 'x:22', 'ssh://host'])
    assert.throws(() => target({mode:'ssh',host,port:8745}), ConnectionError)
  for (const port of [0,65536,-5,'8000.1','8080 ','08745', [8745]])
    assert.throws(() => target({mode:'local',port}), ConnectionError)
  assert.deepEqual(target({mode:'local',host:'unused',port:'8745'}),{mode:'local',port:8745})
  const args = sshArgs('user@work',12345,8745)
  for (const value of ['BatchMode=yes','ForwardAgent=no','StrictHostKeyChecking=yes','ExitOnForwardFailure=yes',
    'ControlPath=none','127.0.0.1:12345:127.0.0.1:8745','user@work']) assert.ok(args.includes(value))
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
    const attempt = connect({mode:'local',port},new AbortController().signal,assert.fail)
    if (valid) assert.equal((await attempt).url,'http://127.0.0.1:'+port+'/desk.html')
    else await assert.rejects(attempt,ConnectionError)
  }
})

test('SSH 仅绑定回环地址，主动断开结束自建进程', async t => {
  const controller = new AbortController()
  const server = probe(t,page)
  let killed = 0
  const run = (file,args,options) => {
    assert.match(file,/ssh(\.exe)?$/)
    assert.equal(options.shell,false)
    assert.equal(options.stdio,'ignore')
    const port = Number(args.at(-2).split(':')[1])
    server.listen(port,'127.0.0.1')
    return Object.assign(new EventEmitter(),{exitCode:null,signalCode:null,kill(){killed++}})
  }
  const result = await connect({mode:'ssh',host:'work',port:8745},controller.signal,assert.fail,run)
  assert.equal(result.url,'http://127.0.0.1:'+server.address().port+'/desk.html')
  controller.abort()
  assert.equal(killed,1)
})

test('SSH 无法启动会中止等待并给出本地化提示', async () => {
  const controller = new AbortController()
  const run = () => {
    const child = new EventEmitter()
    queueMicrotask(()=> child.emit('error',Error('private path')))
    return child
  }
  await assert.rejects(connect({mode:'ssh',host:'work',port:8745}, controller.signal,
    message => controller.abort(Error(message)), run))
  assert.match(controller.signal.reason.message,/OpenSSH/)
  assert.doesNotMatch(controller.signal.reason.message,/private path/)
})
