import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { openSSH, validateSSH } from './ssh.mjs'

const input = {host:'work-1', install:'/opt/stapleport_mindmap-2.0', directory:'/项目/草稿 $(id) ; "test"'}
const opened = {directory:input.directory, created:false}
const frame = (id, data, status = 200) => JSON.stringify({id, status, data})+'\n'

function mockSSH(t) {
  const controller = new AbortController()
  t.after(() => controller.abort())
  const lost = []
  const messages = []
  const child = Object.assign(new EventEmitter(), {
    stdin:new PassThrough(), stdout:new PassThrough(), exitCode:null, signalCode:null,
    kills:0, kill() { this.kills++ }
  })
  child.stdin.on('data', chunk => messages.push(JSON.parse(chunk)))
  const run = (file, args, options) => Object.assign(child, {file, args, options})
  const opening = openSSH(input, controller.signal, message => lost.push(message), run)
  return {child, controller, messages, lost, opening}
}

test('只接受 SSH 别名和规范绝对路径，安装目录不能携带 shell 语法', () => {
  assert.deepEqual(validateSSH({...input, command:'ignored'}), input)
  for (const host of ['-p22','user@host','host:22','ssh://host','two words','host\n','x;cmd','',null,['work'],'x'.repeat(256)])
    assert.throws(() => validateSSH({...input, host}), /主机别名/)
  for (const path of ['/','./rel','/etc/..','/a/./b','//etc','/etc/','/a\0b','/a\nb','/\ud800',false,['/opt']]) {
    assert.throws(() => validateSSH({...input, directory:path}), /工程目录/)
    assert.throws(() => validateSSH({...input, install:path}), /安装目录/)
  }
  for (const install of ['/tmp/中文','/tmp/space here','/tmp/$(id)','/a;sh','/a|b','/a*','/a\\b','/x\''])
    assert.throws(() => validateSSH({...input, install}), /安装目录/)
  assert.throws(() => validateSSH({...input, directory:'/a/.mindmap/hidden'}), /工程目录/)
})

test('系统 SSH 不开隧道，工程名只经标准输入传递，支持中文拆包和多行响应', async t => {
  const {child, controller, messages, lost, opening} = mockSSH(t)
  assert.match(child.file, /[/\\]ssh(\.exe)?$/)
  assert.equal(child.options.shell, false)
  assert.deepEqual(child.options.stdio, ['pipe','pipe','ignore'])
  assert.deepEqual(child.args.slice(-4), [input.host, 'node', input.install+'/server/ssh.mjs', '--stdio'])
  assert.ok(!child.args.join(' ').includes(input.directory))
  for (const flag of ['-T','BatchMode=yes','StrictHostKeyChecking=yes','ControlPath=none',
    'PermitLocalCommand=no','ForwardAgent=no','ForwardX11=no','ClearAllForwardings=yes','Tunnel=no'])
    assert.ok(child.args.includes(flag))
  assert.ok(!child.args.some(arg => /^-[LRD]/.test(arg)))
  assert.deepEqual(messages, [{id:0, op:'open', args:{directory:input.directory}}])
  for (const byte of Buffer.from(frame(0,{...opened, created:true}))) child.stdout.write(Buffer.of(byte))
  const remote = await opening
  assert.equal(remote.created, true)
  assert.ok(remote.label.includes(input.host) && remote.label.includes(input.directory))
  const head = remote.call('head')
  const save = remote.call('commit', {title:'新\n图'})
  assert.deepEqual(messages.slice(1), [{id:1,op:'head',args:null},{id:2,op:'commit',args:{title:'新\n图'}}])
  child.stdout.write(frame(2,{latest:7},409)+frame(1,{host:'work'}))
  assert.deepEqual(await save, {status:409, data:{latest:7}})
  assert.deepEqual(await head, {status:200, data:{host:'work'}})
  const pending = remote.call('read','board')
  controller.abort(Error('private'))
  await assert.rejects(pending,/已取消/)
  await assert.rejects(remote.call('list'),/已取消/)
  child.emit('exit')
  assert.deepEqual(lost, [])
  assert.equal(child.kills, 1)
})

test('启动失败、协议错误和工程不符都关闭连接，错误提示不回显远端内容', async t => {
  const controller = new AbortController()
  const run = () => { throw Error('private') }
  await assert.rejects(openSSH(input, controller.signal, assert.fail, run), /OpenSSH/)
  controller.abort()
  await assert.rejects(openSSH(input, controller.signal, assert.fail, run), /已取消/)
  for (const reply of ['private\n', frame(0,{error:'private'},400), frame(0,{directory:'/private',created:false}),
    frame(0,{directory:input.directory}), frame(1,opened), frame(0,opened,'200'), Buffer.of(255,10), null]) {
    const {child, opening, lost} = mockSSH(t)
    if (reply) child.stdout.write(reply)
    else child.emit('error', Error('private'))
    await assert.rejects(opening, e => !e.message.includes('private') && /远端|OpenSSH/.test(e.message))
    assert.equal(child.kills, 1)
    assert.deepEqual(lost, [])
  }
})

test('限制请求操作、字节数和未完成请求数量，异常掉线统一收尾', async t => {
  const {child, opening, messages, lost} = mockSSH(t)
  child.stdout.write(frame(0,opened))
  const remote = await opening
  for (const op of ['open','exec','constructor']) await assert.rejects(remote.call(op),/不支持/)
  await assert.rejects(remote.call('commit', '图'.repeat(400000)), /1 MiB/)
  const pending = Array.from({length:8}, (_,i) => remote.call(i % 2 ? 'map.locate' : 'map.resolve', {i}))
  await assert.rejects(remote.call('head'), /请求过多/)
  assert.equal(messages.length,9)
  child.stdin.emit('error', Error('private'))
  child.emit('exit')
  child.emit('close')
  await Promise.all(pending.map(request => assert.rejects(request,/已断开/)))
  assert.equal(lost.length, 1)
  assert.doesNotMatch(lost[0], /private/)
  assert.equal(child.kills, 1)
})

test('握手和请求均有超时，超时后不重放写入', async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const first = mockSSH(t)
  t.mock.timers.tick(20000)
  await assert.rejects(first.opening, /超时/)
  assert.equal(first.child.kills, 1)
  const second = mockSSH(t)
  second.child.stdout.write(frame(0,opened))
  const pending = (await second.opening).call('commit', {})
  t.mock.timers.tick(45000)
  await assert.rejects(pending, /超时/)
  assert.equal(second.messages.length, 2)
  assert.equal(second.lost.length, 1)
})

test('未换行的远端响应同样受大小限制', async t => {
  const {child, opening} = mockSSH(t)
  const chunk = Buffer.alloc(1024*1024, 32)
  for (let i=0; i<33; i++) child.stdout.write(chunk)
  await assert.rejects(opening, /过大/)
  assert.equal(child.kills, 1)
})
