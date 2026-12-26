import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {signIn,finishSignIn,restoreSignIn} from '../git-login.ts'

const origin = 'https://mindmap.example'
const config = {clientId:'Iv1_example',slug:'maps-example'}
function browser(t,response={token:'ghu_example'}) {
  const store = new Map(), saved = new Map(), calls = []
  let target
  for (const [key,value] of Object.entries({
    location:{origin,pathname:'/git.html',assign:url=>{target=new URL(url)}},
    localStorage:{setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)},
    sessionStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)}
  })) {
    const prior = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{if (prior) Object.defineProperty(globalThis,key,prior)
      else delete globalThis[key]})
  }
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push({url,...init})
    if (url==='/auth/github/config') return Response.json(config)
    if (typeof response==='function') return response(url,JSON.parse(init.body))
    return Response.json(response)
  })
  async function begin() {
    await signIn()
    const [key,saved] = [...store][0]
    const entry = JSON.parse(saved)
    const query = new URLSearchParams({code:'mock-code',state:entry.state})
    return {key,entry,query,target}
  }
  return {store,calls,begin,saved}
}

test('登录使用固定 GitHub 地址和 S256，回调单次消费，令牌不落盘',async t=>{
  const {store,calls,begin} = browser(t)
  const {entry,query,target} = await begin()
  assert.equal(target.origin+target.pathname,'https://github.com/login/oauth/authorize')
  assert.equal(target.searchParams.get('client_id'),config.clientId)
  assert.equal(target.searchParams.get('redirect_uri'),origin+'/git.html')
  assert.equal(target.searchParams.get('code_challenge_method'),'S256')
  assert.equal(target.searchParams.get('code_challenge'),createHash('sha256').update(entry.verifier).digest('base64url'))
  assert.equal(target.searchParams.get('state'),entry.state)
  assert.notEqual(entry.state,entry.verifier)
  assert.equal(target.href.includes(entry.verifier),false)
  assert.deepEqual(await finishSignIn(query),{token:'ghu_example',install:'https://github.com/apps/maps-example/installations/new'})
  assert.equal(store.size,0)
  await assert.rejects(finishSignIn(query),/失效/)
  assert.deepEqual(calls.map(c=>[c.method,c.url]),[['GET','/auth/github/config'],['POST','/auth/github/exchange']])
  assert.deepEqual(JSON.parse(calls[1].body),{code:'mock-code',verifier:entry.verifier})
  for (const call of calls) {
    assert.equal(call.credentials,call.method==='POST'?'same-origin':'omit')
    assert.equal(call.cache,'no-store')
    assert.equal(call.redirect,'error')
    assert.equal(call.referrerPolicy,'no-referrer')
  }
})

const sessionId = 'c'.repeat(32)
const session = {sessionId,token:'ghu_one',slug:config.slug,expiresIn:28800}
const next = {...session,token:'ghu_two'}
const last = 'mindmap.github.last'

test('持久登录仅记会话标识和仓库编号，刷新后从同源服务取令牌，退出后不再恢复',async t=>{
  const {begin,calls,saved,store} = browser(t,url=>Response.json(url.endsWith('/logout')?{ok:true}:session))
  assert.equal(await restoreSignIn(),undefined)
  const first = await finishSignIn((await begin()).query)
  assert.equal(first.token.remember(42),true)
  assert.deepEqual([...saved],[[last,JSON.stringify({sessionId,repositoryId:42})]])
  const second = await restoreSignIn()
  assert.equal(second.token.lastRepository(),42)
  assert.equal(second.install,first.install)
  assert.equal(await second.token.getToken(),session.token)
  assert.equal(store.size,0)
  assert.equal(calls.length,3)
  await second.token.logout()
  assert.equal(saved.size,0)
  await assert.rejects(second.token.getToken(),/失效/)
  assert.equal(await restoreSignIn(),undefined)
  assert.deepEqual(calls.slice(2).map(c=>c.url),['/auth/github/session','/auth/github/logout'])
  for (const c of calls.slice(2)) {
    assert.equal(c.method,'POST')
    assert.equal(c.credentials,'same-origin')
    assert.equal(c.cache,'no-store')
    assert.equal(c.referrerPolicy,'no-referrer')
    assert.equal(c.redirect,'error')
    assert.deepEqual(JSON.parse(c.body),{sessionId})
  }
})

test('并发续期合并，遇 401 先取其他标签页的最新令牌，必要时只强制换一次',async t=>{
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  let active = session
  const {begin,calls} = browser(t,(_,body)=>{
    if (body.renew) active = next
    return Response.json(active)
  })
  const {token:a} = await finishSignIn((await begin()).query)
  const {token:b} = await restoreSignIn()
  const all = ()=>Promise.all([a.getToken(session.token),a.getToken(session.token),a.getToken()])
  assert.deepEqual(await all(),Array(3).fill(next.token))
  assert.equal(await b.getToken(session.token),next.token)
  assert.deepEqual(calls.slice(3).map(c=>JSON.parse(c.body)),[{sessionId},{sessionId,renew:true},{sessionId}])
  active = {...session,token:'ghu_three'}
  now+=28600*1000
  assert.deepEqual(await Promise.all([a.getToken(),a.getToken()]),[active.token,active.token])
  assert.equal(calls.length,7)
  assert.deepEqual(JSON.parse(calls.at(-1).body),{sessionId})
})

test('临时中断、退出失败保留本地选择，明确失效或身份改变停止恢复',async t=>{
  let result = session
  const {begin,saved} = browser(t,()=>typeof result==='number'?Response.json({error:'error'},{status:result}):Response.json(result))
  const {token} = await finishSignIn((await begin()).query)
  token.remember(42)
  result = 502
  await assert.rejects(restoreSignIn(),/网络/)
  await assert.rejects(token.logout(),/重试/)
  assert.equal(token.lastRepository(),42)
  result = next
  assert.equal((await restoreSignIn()).token.lastRepository(),42)
  for (const expired of [401,409,{...session,sessionId:'b'.repeat(32)}]) {
    result = session
    const active = await finishSignIn((await begin()).query)
    assert.equal(active.token.remember(42),true)
    result = expired
    assert.equal(await restoreSignIn(),undefined)
    assert.equal(saved.size,0)
  }
})

test('后台标签不主动续期，唤醒后立即检查并在临期前更新，临时失败延时重试',async t=>{
  let now = Date.now(), timer, attempt = 0
  t.mock.method(Date,'now',()=>now)
  const {begin} = browser(t,url=>{
    if (url.endsWith('/exchange')) return Response.json(session)
    if (++attempt===1) return Response.json({error:'unavailable'},{status:503})
    return Response.json(next)
  })
  const handlers = new Map()
  const events = {addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:name=>handlers.delete(name)}
  globalThis.document = {...events,hidden:true}
  globalThis.window = {...events,setTimeout:(fn,delay)=>{timer={fn,delay}}}
  t.after(()=>{delete globalThis.window; delete globalThis.document})
  const {token} = await finishSignIn((await begin()).query)
  const messages = []
  token.watch(e=>messages.push(e.message),()=>assert.fail('session changed'))
  assert.equal(timer,undefined)
  document.hidden = false
  await handlers.get('visibilitychange')()
  assert.equal(attempt,0)
  assert.equal(timer.delay,28560*1000)
  now+=timer.delay
  await timer.fn()
  assert.equal(timer.delay,60000)
  assert.equal(messages.length,1)
  now+=timer.delay
  await timer.fn()
  assert.equal(attempt,2)
  assert.equal(await token.getToken(),next.token)
  assert.equal(timer.delay,28560*1000)
  handlers.get('pagehide')()
  assert.equal(handlers.has('visibilitychange'),false)
})

test('换号隔离仓库选择，过期标签的退出不清除新会话',async t=>{
  let login = session
  const {begin} = browser(t,(url,body)=>url.endsWith('/logout') && body.sessionId!==login.sessionId
    ? Response.json({error:'session_changed'},{status:409}):Response.json(login))
  const old = await finishSignIn((await begin()).query)
  old.token.remember(42)
  login = {...next,sessionId:'e'.repeat(32)}
  const current = await finishSignIn((await begin()).query)
  assert.equal(current.token.lastRepository(),undefined)
  current.token.remember(13)
  assert.equal(old.token.remember(42),false)
  await old.token.logout()
  assert.equal((await restoreSignIn()).token.lastRepository(),13)
})

test('状态不符、缺失、过期、重复参数、取消授权均不交换令牌',async t=>{
  const {store,calls,begin} = browser(t)
  for (const mutate of [
    ({query})=>query.set('state','forged'),({query})=>query.delete('state'),
    ({query})=>query.append('code','duplicate'),({query})=>query.append('state','duplicate'),
    ({query})=>query.set('error','access_denied'),({query})=>query.delete('code'),
    ({query})=>query.set('code','a!'),()=>store.clear(),
    ({key,entry})=>store.set(key,JSON.stringify({...entry,started:Date.now()-601000})),
    ({key,entry})=>store.set(key,JSON.stringify({...entry,slug:'../../wrong'}))
  ]) {
    const pending = await begin()
    mutate(pending)
    await assert.rejects(finishSignIn(pending.query),/失效|未完成/)
    assert.equal(store.size,0)
  }
  assert.ok(calls.every(c=>c.method==='GET'))
})

test('第二次登录覆盖上次请求，拒绝非用户令牌和静态站响应',async t=>{
  const {begin,store} = browser(t,{token:'ghs_installation'})
  const first = await begin(), second = await begin()
  assert.notEqual(first.entry.state,second.entry.state)
  await assert.rejects(finishSignIn(first.query),/失效/)
  await assert.rejects(finishSignIn((await begin()).query),/重新登录/)
  assert.equal(store.size,0)
  t.mock.method(globalThis,'fetch',async()=>new Response('Not Found',{status:404}))
  await assert.rejects(signIn(),/未启用/)
  assert.equal(store.size,0)
})
