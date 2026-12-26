import { test } from 'node:test'
import assert from 'node:assert/strict'
import { github, repositories } from '../git-client.ts'

const repo = 'example-team/map_demo'
const base = 'https://api.github.com/repos/'+repo
const token = 'github_pat_fixture'
const loginToken = 'ghu_fixture'
const installationsURL = 'https://api.github.com/user/installations'
const installation = {id:42,repository_selection:'selected',permissions:{contents:'read',issues:'write'},suspended_at:null}
const metadata = {full_name:repo.toUpperCase(),private:true,visibility:'private',has_issues:true}
const sha = '0123456789abcdef'.repeat(2)+'01234567'
const head = (ref='main')=>({ref:'refs/heads/'+ref,object:{type:'commit',sha}})

function mock(t,...results) {
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,...options})
    const result = results.shift()
    if (result instanceof Error) throw result
    if (result instanceof Response) return result
    return Response.json(result)
  })
  return calls
}

function nextPage(data) {
  return Response.json(data,{headers:{Link:'<https://other.invalid/stolen>; rel="next"'}})
}

test('标签页暂存使用经过核实的仓库编号与登录用户编号',async t=>{
  const calls = mock(t,{...metadata,id:42},head(),{}, {id:77}, {id:'77'}, {id:0}, {...metadata,id:43})
  const client = github(repo,token)
  assert.equal(client.repositoryId,undefined)
  await client.read()
  assert.equal(client.repositoryId,42)
  assert.equal(await client.viewer(),77)
  assert.equal(calls[3].url,'https://api.github.com/user')
  await assert.rejects(client.viewer(),/登录账号/)
  await assert.rejects(client.viewer(),/登录账号/)
  await assert.rejects(client.read(),/仓库身份/)
})

test('登录后分页查看获授权的安装和仓库，不跟随返回的地址或读取项目内容',async t=>{
  const first = {...installation,repositories_url:'https://other.invalid/stolen'}
  const calls = mock(t,
    nextPage({installations:[first]}),
    {installations:[first,{...installation,id:61}]},
    nextPage({repositories:[metadata]}),
    {repositories:[{...metadata,full_name:repo},{...metadata,full_name:'example-team/another'}]},
    {repositories:[{...metadata,full_name:'other/map',permissions:{pull:true,push:false}}]})
  assert.deepEqual(await repositories(loginToken),[metadata.full_name,'example-team/another','other/map'])
  assert.deepEqual(calls.map(c=>c.url),[
    '?per_page=100&page=1','?per_page=100&page=2',
    '/42/repositories?per_page=100&page=1','/42/repositories?per_page=100&page=2',
    '/61/repositories?per_page=100&page=1'
  ].map(path=>installationsURL+path))
  for (const c of calls) {
    assert.equal(c.method,'GET')
    assert.equal(c.body,undefined)
    assert.equal(c.credentials,'omit')
    assert.equal(c.referrerPolicy,'no-referrer')
    assert.equal(c.redirect,'error')
    assert.equal(c.cache,'no-store')
    assert.ok(c.signal instanceof AbortSignal)
    assert.deepEqual(c.headers,{Authorization:'Bearer '+loginToken,Accept:'application/vnd.github+json'})
  }
})

test('仓库选择只接受 GitHub App 用户登录令牌，其他凭据不联网',async t=>{
  const calls = mock(t)
  for (const invalid of [undefined,null,{},token,'gho_fixture','ghp_fixture','ghs_fixture','','ghu_','ghu_fake\nHeader: x','ghu_fake?x']) {
    await assert.rejects(repositories(invalid),/登录令牌/)
  }
  assert.equal(calls.length,0)
})

test('跳过全部仓库授权、无效编号、暂停及权限不匹配的安装，空列表不发后续请求',async t=>{
  const invalid = [
    {repository_selection:'all'},{repository_selection:undefined},{suspended_at:'2026-01-01'},{suspended_by:{}},
    {permissions:null},{permissions:{issues:'write'}},{permissions:{contents:'write',issues:'write'}},
    {permissions:{contents:'read',issues:'read'}},{permissions:{contents:'read'}},
    ...[0,-1,1.2,Number.MAX_SAFE_INTEGER+1,'1','../3','4?x=2'].map(id=>({id}))
  ]
  const calls = mock(t,{installations:[]},{installations:[null,...invalid.map(changes=>({...installation,...changes}))]},
    {installations:[installation]},{repositories:[]})
  for (let i=0;i<3;i++) assert.deepEqual(await repositories(loginToken),[])
  assert.equal(calls.length,4)
  assert.equal(calls.filter(c=>c.url.includes('/repositories')).length,1)
})

test('仅返回合法且可用的私库名，排除已归档、停用、禁用 Issues 或缺少读取权限的仓库',async t=>{
  const invalid = [
    {private:false},{private:undefined},{visibility:'internal'},{visibility:'public'},{has_issues:false},{has_issues:undefined},
    {archived:true},{disabled:true},{permissions:{pull:false}},
    ...['invalid','owner/..','x/y?ref=main','a/b#ref','a/%2e%2e','a/'+loginToken,null].map(full_name=>({full_name}))
  ]
  const calls = mock(t,{installations:[installation]},{repositories:[
    null,...invalid.map(changes=>({...metadata,...changes})),
    {...metadata,full_name:'team/ok',archived:false,disabled:false}
  ]})
  assert.deepEqual(await repositories(loginToken),['team/ok'])
  assert.equal(calls.length,2)
})

test('仓库发现拒绝重定向、错误响应、无效列表和超大响应，不回显令牌或私库名',async t=>{
  const secret = loginToken+' '+repo
  const redirect = Response.json({installations:[]})
  Object.defineProperty(redirect,'url',{value:'https://other.invalid/'+loginToken})
  const oversized = new Response(secret,{headers:{'content-length':String(16*1024*1024+1)}})
  const calls = mock(t,redirect,Error(secret),new Response(secret,{status:401}),new Response(secret),oversized,
    {installations:secret},{installations:[installation]},{repositories:secret},{installations:Array(101).fill(installation)},
    {installations:[installation]},nextPage({repositories:[metadata]}),new Response(secret,{status:403}))
  for (const expected of [/重定向/,/连接/,/401/,/JSON/,/16 MB/,/列表无效/,/列表无效/,/列表无效/,/403/]) {
    await assert.rejects(repositories(loginToken),error=>{
      assert.match(error.message,expected)
      assert.ok(!error.stack.includes(loginToken) && !error.stack.toLowerCase().includes(repo))
      return true
    })
  }
  assert.equal(calls.length,12)
})

test('安装和仓库共用分页上限，仓库数量包括过滤前与重复的记录',async t=>{
  const calls = mock(t,
    ...Array.from({length:18},()=>nextPage({installations:[installation]})),
    {installations:[installation]},nextPage({repositories:[metadata]}),
    {installations:[installation]},...Array.from({length:10},()=>nextPage({repositories:Array(100).fill(metadata)})),
    {repositories:[{...metadata,private:false}]})
  await assert.rejects(repositories(loginToken),/20 页/)
  assert.equal(calls.length,20)
  await assert.rejects(repositories(loginToken),/1000 个/)
  assert.equal(calls.length,32)
})

test('翻页时仓库授权扩大到全部，整批停止并丢弃前页结果',async t=>{
  const calls = mock(t,{installations:[installation]},
    nextPage({repository_selection:'selected',repositories:[metadata]}),
    nextPage({repository_selection:'all',repositories:[metadata]}))
  await assert.rejects(repositories(loginToken),/授权范围已变化/)
  assert.equal(calls.length,3)
})

test('无初始化请求，主分支和候选分支都先取提交，再按 SHA 读取根目录工程包',async t=>{
  const workspace = {title:'临时工程'}
  const calls = mock(t,metadata,head(),workspace,metadata,head('agent/issue-27'),workspace)
  const client = github(repo,token)
  assert.equal(calls.length,0)
  assert.deepEqual(await client.read(),{sha,workspace})
  assert.deepEqual(await client.read('agent/issue-27'),{sha,workspace})
  const path = '/contents/project.workspace.json?ref='+sha
  assert.deepEqual(calls.map(c=>c.url),['','/git/ref/heads/main',path,'','/git/ref/heads/agent/issue-27',path].map(p=>base+p))
  for (const c of calls) {
    assert.equal(c.method,'GET')
    assert.equal(c.body,undefined)
    assert.equal(c.credentials,'omit')
    assert.equal(c.referrerPolicy,'no-referrer')
    assert.equal(c.redirect,'error')
    assert.equal(c.cache,'no-store')
    assert.equal(c.headers.Authorization,'Bearer '+token)
    assert.equal(c.headers.Accept,c.url===base+path?'application/vnd.github.raw+json':'application/vnd.github+json')
  }
})

test('路径、令牌类型、分支和 Issue 编号在联网前验证',async t=>{
  const calls = mock(t)
  for (const name of ['','a','owner/.','owner/..','owner/-/issue','https://other.invalid/repo','x/y?ref=tag','a/b#ref','a/%2e%2e','a-/b','a--b/c','a/'.concat('x'.repeat(101))])
    assert.throws(()=>github(name,token),/owner/)
  for (const invalid of ['','ghp_legacy','gho_oauth','github_pat_','ghs_fake\nHeader: x','a'.repeat(40)])
    assert.throws(()=>github(repo,invalid),/令牌/)
  const client = github(repo,token)
  for (const ref of ['master','refs/heads/main','agent/issue-0','agent/issue-02','agent/issue-1/..','agent/issue-1?ref=main',sha])
    await assert.rejects(client.read(ref),/分支/)
  for (const n of [0,-1,2.7,Infinity,'2/comments',Number.MAX_SAFE_INTEGER+1])
    await assert.rejects(client.comment(n,'review'),/编号/)
  assert.equal(calls.length,0)
})

test('每次操作重新验证仓库身份、私有性和 Issues 开关',async t=>{
  const calls = mock(t,...[{private:false},{visibility:'internal'},{has_issues:false},{full_name:'other/map_demo'}].map(changes=>({...metadata,...changes})))
  const client = github(repo,token)
  await assert.rejects(client.read(),/私有仓库/)
  await assert.rejects(client.issue('建议','内容'),/私有仓库/)
  await assert.rejects(client.issues(),/Issues/)
  await assert.rejects(client.comment(1,'确认'),/不匹配/)
  assert.deepEqual(calls.map(c=>[c.url,c.method]),Array(4).fill([base,'GET']))
})

test('拒绝错误分支、标签和畸形提交，不尝试读取工作区',async t=>{
  const calls = mock(t,metadata,head('other'),metadata,{...head(),object:{type:'tag',sha}},metadata,{...head(),object:{type:'commit',sha:'main&x=1'}})
  const client = github(repo,token)
  for (let i=0;i<3;i++) await assert.rejects(client.read(),/SHA/)
  assert.equal(calls.length,6)
  assert.ok(calls.every(c=>!c.url.includes('contents')))
})

test('Issues 包含已关闭项并过滤 PR，翻页仅构造当前仓库地址',async t=>{
  const issue = {title:'建议',number:3,body:null,state:'open'}
  const closed = {title:'完成',number:1,body:'说明',state:'closed'}
  const first = nextPage([{...issue,user:{}},{number:2,pull_request:{}}])
  const calls = mock(t,metadata,first,[closed])
  assert.deepEqual(await github(repo,'ghs_fixture').issues(),[{...issue,body:''},closed])
  assert.deepEqual(calls.map(c=>c.url),[base,...[1,2].map(page=>base+'/issues?state=all&per_page=100&page='+page)])
})

test('只向创建 Issue 和评论的地址 POST，评论前检查 Issue',async t=>{
  const calls = mock(t,metadata,{number:7},metadata,{number:7,repository_url:base,state:'open',body:'request'},{id:13})
  const client = github(repo,'ghu_fixture')
  assert.equal(await client.issue('提案','内容'),7)
  assert.equal(await client.comment(7,'保留','request'),undefined)
  assert.deepEqual(calls.map(c=>[c.method,c.url,c.body && JSON.parse(c.body)]),[
    ['GET',base,undefined],['POST',base+'/issues',{title:'提案',body:'内容'}],
    ['GET',base,undefined],['GET',base+'/issues/7',undefined],['POST',base+'/issues/7/comments',{body:'保留'}]
  ])
})

test('禁止向 PR、其他 Issue 和其他仓库发送评论，拦截含访问令牌的内容',async t=>{
  const calls = mock(t,metadata,{number:7,pull_request:{}},metadata,{number:9},metadata,{number:7,repository_url:base+'-elsewhere'})
  const client = github(repo,token)
  await assert.rejects(client.comment(7,'保留'),/Pull Request/)
  await assert.rejects(client.comment(7,'保留'),/编号/)
  await assert.rejects(client.comment(7,'保留'),/当前仓库/)
  await assert.rejects(client.issue('建议',token),/移除/)
  await assert.rejects(client.comment(7,token),/移除/)
  assert.equal(calls.length,6)
  assert.ok(calls.every(c=>c.method==='GET'))
})

test('重定向、请求异常、HTTP 错误和 JSON 解析错误不会泄漏令牌',async t=>{
  const response = Response.json(metadata)
  Object.defineProperty(response,'url',{value:base+'-other'})
  const calls = mock(t,response,Error(token),new Response(token,{status:401}),new Response(token))
  for (const expected of [/重定向/,/连接/,/401/,/JSON/]) {
    await assert.rejects(github(repo,token).read(),error=>{
      assert.match(error.message,expected)
      assert.ok(!error.stack.includes(token))
      return true
    })
  }
  assert.equal(calls.length,4)
})

test('声明大小和实际字节都受 16 MB 限制，流超限后立即取消',async t=>{
  const limit = 16*1024*1024
  let cancelled = false
  const overflow = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(limit+1)) },
    cancel() { cancelled = true }
  }))
  const declared = new Response('{}',{headers:{'content-length':String(limit+1)}})
  mock(t,metadata,head(),declared,metadata,head(),overflow)
  const client = github(repo,token)
  await assert.rejects(client.read(),/16 MB/)
  await assert.rejects(client.read(),/16 MB/)
  assert.equal(cancelled,true)
})

test('仓库被替换、Issue 已关闭或正文变更时停止写入',async t=>{
  const repo1 = {...metadata,id:123}
  const calls = mock(t,repo1,{number:7,state:'closed',body:'request'},repo1,{number:7,state:'open',body:'changed'},{...metadata,id:456})
  const client = github(repo,token)
  for (let i=0;i<3;i++) await assert.rejects(client.comment(7,'review','request'),/已变化/)
  assert.equal(calls.length,5)
  assert.ok(calls.every(c=>c.method==='GET'))
})
