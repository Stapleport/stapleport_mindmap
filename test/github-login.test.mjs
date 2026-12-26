import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../github-login.mjs'

const origin = 'https://maps.example'
const env = {
  SITE_ORIGIN:origin,GITHUB_CLIENT_ID:'Iv1_example',GITHUB_APP_SLUG:'map-example',
  GITHUB_CLIENT_SECRET:'mock+secret&value'
}
const config = '/auth/github/config'
const exchange = '/auth/github/exchange'
const input = {code:'mock-code_1234567890',verifier:'_-A'+'a'.repeat(40)}
const body = JSON.stringify(input)
const result = {access_token:'ghu_fixture',expires_in:28800,refresh_token:'ghr_private',token_type:'bearer'}
const headers = {Origin:origin,'Content-Type':'application/json'}

function post(data=body,overrides={},base=origin) {
  return new Request(base+exchange,{method:'POST',headers:{...headers,...overrides},body:data,duplex:'half'})
}

function mock(t,...results) {
  return t.mock.method(globalThis,'fetch',async ()=>{
    const item = results.shift()
    if (item instanceof Error) throw item
    return item instanceof Response ? item : Response.json(item)
  }).mock
}

async function check(request,status,settings=env) {
  const response = await worker.fetch(request,settings)
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
  for (const name of ['access-control-allow-origin','set-cookie','location'])
    assert.equal(response.headers.has(name),false)
  const data = await response.json()
  if (status!==200) {
    assert.deepEqual(Object.keys(data),['error'])
    for (const secret of [input.code,input.verifier,env.GITHUB_CLIENT_SECRET,result.access_token,result.refresh_token])
      assert.ok(!data.error.includes(secret))
  }
  return data
}

test('配置仅公开客户端 ID 与应用名，GET 允许浏览器省略 Origin',async t=>{
  const calls = mock(t)
  const expected = {clientId:env.GITHUB_CLIENT_ID,slug:env.GITHUB_APP_SLUG}
  assert.deepEqual(await check(new Request(origin+config),200),expected)
  assert.deepEqual(await check(new Request(origin+config,{headers:{Origin:origin}}),200),expected)
  assert.equal(calls.callCount(),0)
})

test('缺少任一配置或回调源非法时两个接口均停用',async t=>{
  const calls = mock(t)
  const invalid = ['','invalid',origin+'/',origin+'/path',origin+'?x','https://name@maps.example',
    'http://maps.example','http://localhost:8787','http://127.0.0.1','http://127.0.0.1:0','http://127.0.0.2:8787']
  for (const changes of [
    ...Object.keys(env).map(key=>({[key]:undefined})),...invalid.map(SITE_ORIGIN=>({SITE_ORIGIN})),
    {GITHUB_CLIENT_SECRET:' '},{GITHUB_CLIENT_SECRET:'<SET_ME>'},{GITHUB_APP_SLUG:'../other'},{GITHUB_CLIENT_ID:'bad&id'}
  ]) {
    for (const request of [new Request(origin+config),post()]) await check(request,503,{...env,...changes})
  }
  assert.equal(calls.callCount(),0)
})

test('只支持指定路由、方法和同源请求，不响应跨域预检',async t=>{
  const calls = mock(t)
  const other = 'https://maps.example.invalid'
  for (const path of ['/',config+'/',config+'?code=123',exchange+'?code=123','/auth/github/refresh'])
    await check(new Request(origin+path),404)
  for (const [path,method] of [[config,'POST'],[config,'HEAD'],[exchange,'OPTIONS'],[exchange,'GET'],[exchange,'PUT']])
    await check(new Request(origin+path,{method}),405)
  const noOrigin = post()
  noOrigin.headers.delete('Origin')
  for (const request of [
    new Request(other+config),new Request(origin+config,{headers:{Origin:other}}),
    new Request(origin+config,{headers:{Host:'other.example'}}),noOrigin,
    post(body,{Origin:other}),post(body,{Origin:'null'}),post(body,{Host:'maps.example:8080'}),
    post(body,{},other),post(body,{},'http://maps.example'),post(body,{'Sec-Fetch-Site':'same-site'})
  ]) await check(request,403)
  assert.equal(calls.callCount(),0)
})

test('只接受包含两个唯一字符串字段的 JSON 及 43 位 base64url 校验码',async t=>{
  const calls = mock(t)
  for (const mime of ['text/plain','application/x-www-form-urlencoded','application/jsonp','application/json;charset=latin1'])
    await check(post(body,{'Content-Type':mime}),415)
  await check(post(body,{'Content-Encoding':'gzip'}),415)
  for (const data of [
    '',null,'{','[]','null','{}',JSON.stringify([input]),'{"code":"old",'+body.slice(1),
    ...[{code:input.code},{verifier:input.verifier},{...input,redirect_uri:origin},{...input,state:'extra'},
      ...['','x'.repeat(257),'bad&code','bad\ncode',null,[input.code],123].map(code=>({...input,code})),
      ...['a'.repeat(42),'a'.repeat(44),'='.repeat(43),[input.verifier],null].map(verifier=>({...input,verifier}))
    ].map(value=>JSON.stringify(value))
  ]) await check(post(data),400)
  assert.equal(calls.callCount(),0)
})

test('同时限制声明长度与流式实际字节，超出立即取消读取',async t=>{
  const calls = mock(t)
  await check(post(body,{'Content-Length':'1025'}),413)
  await check(post(body,{'Content-Length':'1'}),400)
  await check(post(body,{'Content-Length':'invalid'}),400)
  let cancelled = false
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(512))
      controller.enqueue(new Uint8Array(513))
    },
    cancel() { cancelled = true }
  })
  await check(post(stream),413)
  assert.ok(cancelled)
  assert.equal(calls.callCount(),0)
})

test('固定 GitHub 地址、回调和 PKCE 表单，忽略来访凭据，仅返回短期令牌',async t=>{
  const calls = mock(t,result,{...result,expires_in:3600})
  for (const base of [origin,'http://127.0.0.1:8787']) {
    const request = post(body,{
      Origin:base,Host:new URL(base).host,'Content-Type':'application/json; charset=UTF-8',
      Cookie:'browser=private',Authorization:'Bearer private','X-Forwarded-Host':'elsewhere.example'
    },base)
    assert.deepEqual(await check(request,200,{...env,SITE_ORIGIN:base}),{token:result.access_token})
    const [url,options] = calls.calls.at(-1).arguments
    assert.equal(url,'https://github.com/login/oauth/access_token')
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'manual')
    assert.equal(options.cache,'no-store')
    assert.ok(options.signal instanceof AbortSignal)
    assert.deepEqual(options.headers,{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'})
    const form = new URLSearchParams(options.body)
    assert.equal(form.size,5)
    assert.deepEqual(Object.fromEntries(form),{
      client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,
      code:input.code,code_verifier:input.verifier,redirect_uri:base+'/git.html'
    })
  }
  assert.equal(calls.callCount(),2)
})

test('GitHub 异常、重定向和无效响应均不回显，无重试或刷新',async t=>{
  const redirected = Response.json(result)
  Object.defineProperty(redirected,'redirected',{value:true})
  const changed = Response.json(result)
  Object.defineProperty(changed,'url',{value:'https://other.example/'})
  const invalid = [
    Error(env.GITHUB_CLIENT_SECRET),Response.redirect('https://other.example/',307),redirected,changed,
    Response.json(result,{status:403}),new Response(JSON.stringify(result)),
    new Response('{',{headers:{'Content-Type':'application/json'}}),{...result,padding:'x'.repeat(8192)},
    {...result,error:input.code,error_description:input.verifier},{...result,token_type:'other'},null,
    ...['ghr_private','ghp_personal','gho_oauth','ghs_installation','ghu_','ghu_invalid\n',null,[result.access_token]]
      .map(access_token=>({...result,access_token})),
    ...[undefined,0,-1,28801,'28800',1.5,null].map(expires_in=>({...result,expires_in}))
  ]
  const calls = mock(t,...invalid)
  for (const item of invalid) assert.deepEqual(await check(post(),502),{error:'exchange_failed'})
  assert.equal(calls.callCount(),invalid.length)
})

test('请求流或 GitHub 响应流超时均取消读取并终止交换',async t=>{
  const controllers = []
  t.mock.method(AbortSignal,'timeout',ms=>{
    assert.ok(ms>0 && ms<=15000)
    const controller = new AbortController()
    controllers.push(controller)
    return controller.signal
  })
  const pending = ()=>new ReadableStream({pull() { controllers.at(-1).abort() }},{highWaterMark:0})
  const calls = mock(t,new Response(pending(),{headers:{'Content-Type':'application/json'}}))
  await check(post(pending()),408)
  assert.equal(calls.callCount(),0)
  await check(post(),504)
  assert.equal(calls.callCount(),1)
  assert.ok(calls.calls[0].arguments[1].signal.aborted)
})
