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
const session = '/auth/github/session'
const logout = '/auth/github/logout'
const input = {code:'mock-code_1234567890',verifier:'_-A'+'a'.repeat(40)}
const body = JSON.stringify(input)
const result = {access_token:'ghu_fixture',expires_in:28800,refresh_token:'ghr_private',token_type:'bearer'}
const tokens = {...result,refresh_token_expires_in:15897600}
const rotated = {...tokens,access_token:'ghu_rotated',refresh_token:'ghr_replaced'}
const persistent = {...env,GITHUB_SESSION_KEY:'a1B2'.repeat(16)}
const maxAge = 30*86400
const headers = {Origin:origin,'Content-Type':'application/json'}

function post(data=body,overrides={},base=origin,path=exchange) {
  return new Request(base+path,{method:'POST',headers:{...headers,...overrides},body:data,duplex:'half'})
}

function auth(path,data={},cookie='',base=origin) {
  return post(JSON.stringify(data),{Origin:base,...(cookie?{Cookie:cookie}:{})},base,path)
}

function mock(t,...results) {
  return t.mock.method(globalThis,'fetch',async ()=>{
    const item = results.shift()
    if (item instanceof Error) throw item
    return item instanceof Response ? item : Response.json(item)
  }).mock
}

async function verify(request,status,settings=persistent,expectedAge) {
  const response = await worker.fetch(request,settings)
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
  for (const name of ['access-control-allow-origin','location'])
    assert.equal(response.headers.has(name),false)
  const header = response.headers.get('set-cookie')
  if (expectedAge===undefined) assert.equal(header,null)
  else {
    assert.ok(header && header.length<4096)
    const [pair,...attributes] = header.split('; ')
    assert.match(pair,expectedAge ? /^__Host-mindmap-github=[\w-]+$/ : /^__Host-mindmap-github=$/)
    assert.deepEqual(attributes.sort(),['HttpOnly','Max-Age='+expectedAge,'Path=/','SameSite=Strict','Secure'])
  }
  const data = await response.json()
  const metadata = JSON.stringify(Object.fromEntries(response.headers))
  for (const secret of [env.GITHUB_CLIENT_SECRET,persistent.GITHUB_SESSION_KEY,result.refresh_token,rotated.refresh_token]) {
    assert.ok(!metadata.includes(secret))
    assert.ok(!JSON.stringify(data).includes(secret))
  }
  for (const secret of [result.access_token,rotated.access_token,data.sessionId]) if (secret) assert.ok(!metadata.includes(secret))
  if (status!==200) {
    assert.deepEqual(Object.keys(data),['error'])
    for (const secret of [input.code,input.verifier,env.GITHUB_CLIENT_SECRET,result.access_token,result.refresh_token])
      assert.ok(!data.error.includes(secret))
  }
  return {data,cookie:header?.split(';')[0]}
}

async function check(request,status,settings=env) {
  return (await verify(request,status,settings)).data
}

test('配置仅公开客户端 ID 与应用名，GET 允许浏览器省略 Origin',async t=>{
  const calls = mock(t)
  const expected = {clientId:env.GITHUB_CLIENT_ID,slug:env.GITHUB_APP_SLUG}
  assert.deepEqual(await check(new Request(origin+config),200),expected)
  assert.deepEqual(await check(new Request(origin+config,{headers:{Origin:origin}}),200),expected)
  assert.equal(calls.callCount(),0)
})

test('缺少登录配置或回调源非法时所有接口均停用',async t=>{
  const calls = mock(t)
  const invalid = ['','invalid',origin+'/',origin+'/path',origin+'?x','https://name@maps.example',
    'http://maps.example','http://localhost:8787','http://127.0.0.1','http://127.0.0.1:0','http://127.0.0.2:8787']
  for (const changes of [
    ...Object.keys(env).map(key=>({[key]:undefined})),...invalid.map(SITE_ORIGIN=>({SITE_ORIGIN})),
    {GITHUB_CLIENT_SECRET:' '},{GITHUB_CLIENT_SECRET:'<SET_ME>'},{GITHUB_APP_SLUG:'../other'},{GITHUB_CLIENT_ID:'bad&id'}
  ]) {
    for (const request of [new Request(origin+config),post(),auth(session),auth(logout)]) await check(request,503,{...env,...changes})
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

test('请求流或 GitHub 响应流超时均取消读取，续期超时保留 Cookie',async t=>{
  const controllers = []
  t.mock.method(AbortSignal,'timeout',ms=>{
    assert.ok(ms>0 && ms<=15000)
    const controller = new AbortController()
    controllers.push(controller)
    return controller.signal
  })
  const pending = ()=>new ReadableStream({pull() { controllers.at(-1).abort() }},{highWaterMark:0})
  const stalled = ()=>new Response(pending(),{headers:{'Content-Type':'application/json'}})
  const calls = mock(t,stalled(),tokens,stalled())
  await check(post(pending()),408)
  assert.equal(calls.callCount(),0)
  await check(post(),504)
  assert.equal(calls.callCount(),1)
  assert.ok(calls.calls[0].arguments[1].signal.aborted)
  const {data:{sessionId},cookie} = await verify(post(),200,persistent,maxAge)
  const timeout = await verify(auth(session,{sessionId,renew:true},cookie),504)
  assert.deepEqual(timeout.data,{error:'refresh_timeout'})
  assert.equal(calls.callCount(),3)
  assert.ok(calls.calls[2].arguments[1].signal.aborted)
})

test('只有 HTTPS 和独立的 32 字节十六进制密钥才能签发会话，配置不含密钥',async t=>{
  const local = 'http://127.0.0.1:8787'
  const settings = [
    env,{...persistent,SITE_ORIGIN:local},{...persistent,GITHUB_CLIENT_SECRET:persistent.GITHUB_SESSION_KEY},
    ...['','a'.repeat(63),'a'.repeat(65),'z'.repeat(64),[persistent.GITHUB_SESSION_KEY]].map(GITHUB_SESSION_KEY=>({...env,GITHUB_SESSION_KEY}))
  ]
  const calls = mock(t,...settings.map(()=>tokens))
  assert.deepEqual(await check(new Request(origin+config),200,persistent),{clientId:env.GITHUB_CLIENT_ID,slug:env.GITHUB_APP_SLUG})
  for (const current of settings) {
    const base = current.SITE_ORIGIN
    assert.deepEqual(await check(auth(exchange,input,'',base),200,current),{token:tokens.access_token})
    await check(auth(session,{},'',base),401,current)
  }
  assert.equal(calls.callCount(),settings.length)
})

test('恢复与退出仅接受同源 POST 及各自的严格 JSON 结构',async t=>{
  const calls = mock(t)
  const sessionId = 'a'.repeat(32)
  const id = JSON.stringify({sessionId})
  for (const path of [session,logout]) {
    for (const method of ['GET','OPTIONS']) await verify(new Request(origin+path,{method}),405)
    await verify(auth(path+'?renew=true'),404)
    const missing = auth(path,{sessionId})
    missing.headers.delete('origin')
    await verify(missing,403)
    for (const overrides of [{Origin:'https://other.example'},{Host:'elsewhere.example'},{'Sec-Fetch-Site':'same-site'}])
      await verify(post(id,overrides,origin,path),403)
    await verify(post(id,{'Content-Type':'text/plain'},origin,path),415)
    await verify(post(' '.repeat(1025),{},origin,path),413)
    for (const data of [
      null,[],{renew:true},{sessionId,renew:false},{sessionId,renew:'true'},{sessionId,extra:true},
      {sessionId,refresh_token:tokens.refresh_token},{sessionId,token:tokens.access_token},
      ...['','a'.repeat(31),'a'.repeat(33),'A'.repeat(32),null,[sessionId]].map(sessionId=>({sessionId}))
    ]) await verify(auth(path,data),400)
    await verify(post('{"sessionId":"old",'+id.slice(1),{},origin,path),400)
  }
  await verify(auth(logout),400)
  await verify(auth(logout,{sessionId,renew:true}),400)
  await verify(auth(session),401)
  assert.equal(calls.callCount(),0)
})

test('刷新页面和跨标签页复用同一会话，剩 5 分钟轮换并沿用会话 ID，401 可强制轮换',async t=>{
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  const next = {...tokens,access_token:'ghu_final',refresh_token:'ghr_final'}
  const calls = mock(t,tokens,rotated,next)
  const initial = await verify(post(),200,persistent,maxAge)
  const {sessionId} = initial.data
  assert.match(sessionId,/^[a-f0-9]{32}$/)
  const expected = {sessionId,token:tokens.access_token,expiresIn:28800,slug:env.GITHUB_APP_SLUG}
  assert.deepEqual(initial.data,expected)
  const cookie = 'unrelated=1; '+initial.cookie+'; extra=2'
  assert.deepEqual((await verify(auth(session,{},cookie),200)).data,expected)
  now += (28800-301)*1000
  assert.deepEqual((await verify(auth(session,{sessionId},cookie),200)).data,{...expected,expiresIn:301})
  assert.equal(calls.callCount(),1)
  now += 1000
  const renewed = await verify(auth(session,{sessionId},cookie),200,persistent,maxAge)
  assert.notEqual(renewed.cookie,initial.cookie)
  assert.deepEqual(renewed.data,{...expected,token:rotated.access_token})
  assert.deepEqual((await verify(auth(session,{},renewed.cookie),200)).data,renewed.data)
  const forced = await verify(auth(session,{sessionId,renew:true},renewed.cookie),200,persistent,maxAge)
  assert.deepEqual(forced.data,{...expected,token:next.access_token})
  assert.notEqual(forced.cookie,renewed.cookie)
  assert.equal(calls.callCount(),3)
  for (const [index,token] of [[1,tokens],[2,rotated]]) {
    const [url,options] = calls.calls[index].arguments
    assert.equal(url,'https://github.com/login/oauth/access_token')
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'manual')
    assert.equal(options.cache,'no-store')
    assert.deepEqual(options.headers,{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'})
    assert.deepEqual(Object.fromEntries(options.body),{
      client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,
      grant_type:'refresh_token',refresh_token:token.refresh_token
    })
  }
})

test('关闭浏览器后在期限内可续期，服务端按 30 天及刷新凭据寿命中较短者拒绝过期会话',async t=>{
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  const calls = mock(t,tokens,{...rotated,refresh_token_expires_in:86400})
  const first = await verify(post(),200,persistent,maxAge)
  now += (maxAge-1)*1000
  const second = await verify(auth(session,{},first.cookie),200,persistent,86400)
  assert.equal(second.data.sessionId,first.data.sessionId)
  assert.equal(second.data.token,rotated.access_token)
  now += 1000
  await verify(auth(session,{},first.cookie),401,persistent,0)
  assert.equal((await verify(auth(session,{},second.cookie),200)).data.expiresIn,28799)
  now += 86399*1000
  await verify(auth(session,{},second.cookie),401,persistent,0)
  assert.equal(calls.callCount(),2)
})

test('会话绑定站点和应用，拒绝密钥变更、篡改、重复、非法和超长 Cookie',async t=>{
  const calls = mock(t,tokens)
  const {cookie} = await verify(post(),200,persistent,maxAge)
  const [name,value] = cookie.split('=')
  const changed = name+'='+(value[0]==='a'?'b':'a')+value.slice(1)
  for (const item of [changed,cookie.slice(0,-4),cookie+'; '+cookie,cookie+'=',name+'=?',name+'='+'a'.repeat(4096)])
    await verify(auth(session,{},item),401,persistent,0)
  for (const settings of [
    {...persistent,GITHUB_SESSION_KEY:'b'.repeat(64)},{...persistent,GITHUB_CLIENT_ID:'other'},
    {...persistent,SITE_ORIGIN:'https://other.example'}
  ]) await verify(auth(session,{},cookie,settings.SITE_ORIGIN),401,settings,0)
  assert.equal(calls.callCount(),1)
})

test('重新登录生成新会话，旧标签页不能取用、续期或清除新会话，退出幂等',async t=>{
  const calls = mock(t,tokens,tokens)
  const first = await verify(post(),200,persistent,maxAge)
  const second = await verify(auth(exchange,input,first.cookie),200,persistent,maxAge)
  const {sessionId} = second.data
  assert.notEqual(sessionId,first.data.sessionId)
  const old = {sessionId:first.data.sessionId}
  for (const request of [auth(session,old,second.cookie),auth(session,{...old,renew:true},second.cookie),auth(logout,old,second.cookie)])
    assert.deepEqual((await verify(request,409)).data,{error:'session_changed'})
  for (const [cookie,settings] of [[second.cookie,persistent],['',persistent],[second.cookie+'!',persistent],[second.cookie,env]]) {
    const done = await verify(auth(logout,{sessionId},cookie),200,settings,0)
    assert.deepEqual(done.data,{ok:true})
  }
  assert.equal(calls.callCount(),2)
})

test('持久化登录拒绝错误令牌类型、长度与刷新期限',async t=>{
  const invalid = [
    {...tokens,access_token:'ghu_'+'a'.repeat(1025)},
    ...['ghu_wrong','ghr_','ghr_!','ghr_'+'a'.repeat(1025),undefined,[tokens.refresh_token]].map(refresh_token=>({...tokens,refresh_token})),
    ...[undefined,0,-1,1.2,15897601,'15897600'].map(refresh_token_expires_in=>({...tokens,refresh_token_expires_in}))
  ]
  const calls = mock(t,...invalid)
  for (const item of invalid) await verify(post(),502)
  assert.equal(calls.callCount(),invalid.length)
})

test('续期遇到网络、上游、配置或响应异常保留会话，明确失效才清除',async t=>{
  const revoked = {error:'bad_refresh_token',error_description:tokens.refresh_token}
  const transient = [
    Error(tokens.refresh_token),Response.redirect('https://other.example/',307),
    Response.json(revoked,{status:503}),Response.json(revoked,{status:429}),
    Response.json({error:'incorrect_client_credentials'},{status:401}),
    {error:'temporarily_unavailable'},result,{...rotated,refresh_token:'invalid'},null
  ]
  const calls = mock(t,tokens,...transient,rotated,revoked,Response.json(revoked,{status:400}))
  const {data:{sessionId},cookie} = await verify(post(),200,persistent,maxAge)
  const renew = ()=>auth(session,{sessionId,renew:true},cookie)
  for (const response of transient) assert.deepEqual((await verify(renew(),502)).data,{error:'refresh_failed'})
  assert.equal((await verify(renew(),200,persistent,maxAge)).data.token,rotated.access_token)
  for (let count=0;count<2;count++)
    assert.deepEqual((await verify(renew(),401,persistent,0)).data,{error:'session_expired'})
  assert.equal(calls.callCount(),transient.length+4)
})
