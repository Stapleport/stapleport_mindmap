import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {signIn,finishSignIn} from '../git-login.ts'

const origin = 'https://mindmap.example'
const config = {clientId:'Iv1_example',slug:'maps-example'}
function browser(t,response={token:'ghu_example'}) {
  const store = new Map(), calls = []
  let target
  for (const [key,value] of Object.entries({
    location:{origin,pathname:'/git.html',assign:url=>{target=new URL(url)}},
    sessionStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)}
  })) {
    const prior = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{if (prior) Object.defineProperty(globalThis,key,prior)
      else delete globalThis[key]})
  }
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push({url,...init})
    return Response.json(url==='/auth/github/config'?config:response)
  })
  async function begin() {
    await signIn()
    const [key,saved] = [...store][0]
    const entry = JSON.parse(saved)
    const query = new URLSearchParams({code:'mock-code',state:entry.state})
    return {key,entry,query,target}
  }
  return {store,calls,begin}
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
    assert.equal(call.credentials,'omit')
    assert.equal(call.cache,'no-store')
    assert.equal(call.redirect,'error')
    assert.equal(call.referrerPolicy,'no-referrer')
  }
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
