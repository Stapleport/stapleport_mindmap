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

function session(...results) {
  const requested = []
  return {requested,async getToken(rejected) {
    requested.push(rejected)
    const result = results.shift()
    if (result instanceof Error) throw result
    return result
  }}
}

const unauthorized = ()=>new Response(loginToken,{status:401})

test('恢复时先核对仓库编号，拒绝同名替换、缺失或类型不匹配的编号',async t=>{
  const calls = mock(t,{...metadata,id:43},metadata,{...metadata,id:'42'},{...metadata,id:42},head(),{})
  for (const invalid of [null,'42',0,-1,1.5,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>github(repo,loginToken,invalid),/仓库编号/)
  const client = github(repo,session(...Array(6).fill(loginToken)),42)
  await assert.rejects(client.read(),/仓库身份/)
  await assert.rejects(client.read('agent/issue-1'),/仓库身份/)
  await assert.rejects(client.issue('建议','内容'),/仓库身份/)
  assert.deepEqual(calls.map(c=>[c.url,c.method]),Array(3).fill([base,'GET']))
  assert.equal(client.repositoryId,undefined)
  assert.deepEqual(await client.read(),{sha,workspace:{}})
  assert.equal(client.repositoryId,42)
})

test('仓库发现按页取令牌，401 后重试原页，仅报告已授权且未重复的有效仓库编号',async t=>{
  const renewed = 'ghu_renewed'
  const auth = session(loginToken,renewed,'ghu_next','ghu_last')
  const invalidIds = [undefined,null,'12',0,-1,1.5,Number.MAX_SAFE_INTEGER+1]
    .map((id,i)=>({...metadata,id,full_name:'team/no-id-'+i}))
  const calls = mock(t,unauthorized(),{installations:[installation]},
    nextPage({repositories:[{...metadata,id:11},{...metadata,id:12,full_name:'team/archived',archived:true}]}),
    {repositories:[{...metadata,id:13,full_name:repo},...invalidIds,
      {...metadata,id:14,full_name:'team/'+loginToken},{...metadata,id:15,full_name:'team/'+renewed},
      {...metadata,id:16,full_name:'team/second'}]})
  const found = []
  const names = await repositories(auth,(name,id)=>found.push([name,id]))
  assert.deepEqual(names,[metadata.full_name,...invalidIds.map(item=>item.full_name),'team/second'])
  assert.deepEqual(found,[[metadata.full_name,11],['team/second',16]])
  assert.deepEqual(auth.requested,[undefined,loginToken,undefined,undefined])
  assert.deepEqual(calls.map(c=>c.headers.Authorization),[loginToken,renewed,'ghu_next','ghu_last'].map(v=>'Bearer '+v))
  assert.equal(calls[0].url,calls[1].url)
})

test('账号和工程包都使用每次请求前取得的令牌，重试保留原始文件格式',async t=>{
  const values = [loginToken,'ghu_repo','ghu_ref','ghu_file','ghu_renewed']
  const auth = session(...values)
  const calls = mock(t,{id:77},metadata,head(),unauthorized(),{title:'工程'})
  const client = github(repo,auth)
  assert.equal(await client.viewer(),77)
  assert.deepEqual(await client.read(),{sha,workspace:{title:'工程'}})
  assert.deepEqual(auth.requested,[undefined,undefined,undefined,undefined,'ghu_file'])
  assert.deepEqual(calls.map(c=>c.headers.Authorization),values.map(v=>'Bearer '+v))
  assert.equal(calls[3].url,calls[4].url)
  assert.equal(calls[4].headers.Accept,'application/vnd.github.raw+json')
})

test('GET 最多重试一次，网络中断、403 和重定向不触发续期',async t=>{
  const redirected = unauthorized()
  Object.defineProperty(redirected,'redirected',{value:true})
  const auth = session(loginToken,'ghu_new',loginToken,loginToken,loginToken)
  const calls = mock(t,unauthorized(),unauthorized(),Error(loginToken),new Response(loginToken,{status:403}),redirected)
  const client = github(repo,auth)
  for (const expected of [/401/,/连接/,/403/,/重定向/]) {
    await assert.rejects(client.viewer(),error=>{
      assert.match(error.message,expected)
      assert.ok(!error.stack.includes(loginToken))
      return true
    })
  }
  assert.deepEqual(auth.requested,[undefined,loginToken,undefined,undefined,undefined])
  assert.equal(calls.length,5)
})

test('发 Issue 或评论遇到 401 只续期，不重发，网络中断也需手工核对',async t=>{
  const issue = {number:7,state:'open',body:'request'}
  const calls = mock(t,metadata,unauthorized(),metadata,issue,unauthorized(),metadata,Error(loginToken))
  const auth = session(loginToken,'ghu_issue','ghu_next','ghu_next','ghu_next','ghu_comment','ghu_last','ghu_last','ghu_last')
  const client = github(repo,auth)
  await assert.rejects(client.issue('建议','内容'),/401.*核对/)
  await assert.rejects(client.comment(7,'保留','request'),/401.*核对/)
  await assert.rejects(client.issue('建议','内容'),/连接中断.*核对/)
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.url),[base+'/issues',base+'/issues/7/comments',base+'/issues'])
  assert.deepEqual(auth.requested.filter(Boolean),['ghu_issue','ghu_comment'])
})

test('动态令牌首次获取和续期只接受 GitHub App 用户令牌，保留登录错误',async t=>{
  const calls = mock(t,unauthorized(),unauthorized())
  for (const invalid of [null,undefined,token,'ghs_install','ghr_refresh','ghu_','ghu_test\n','ghu_bad?x']) {
    await assert.rejects(repositories(session(invalid)),/登录令牌/)
    await assert.rejects(github(repo,session(invalid)).read(),/登录令牌/)
  }
  const expired = Error('请重新登录')
  await assert.rejects(github(repo,session(expired)).viewer(),error=>error===expired)
  assert.equal(calls.length,0)
  await assert.rejects(repositories(session(loginToken,token)),/登录令牌/)
  await assert.rejects(github(repo,session(loginToken,expired)).viewer(),error=>error===expired)
  assert.equal(calls.length,2)
})

test('登录或续期异常带有凭据时仅提示重新登录',async t=>{
  const calls = mock(t,unauthorized())
  for (const auth of [session(Error('刷新失败 ghr_refresh')),session(loginToken,Error('已失效 '+loginToken))]) {
    await assert.rejects(github(repo,auth).viewer(),error=>{
      assert.match(error.message,/重新登录/)
      assert.doesNotMatch(error.stack,/gh[ur]_/)
      return true
    })
  }
  assert.equal(calls.length,1)
})

test('动态令牌模式禁止将当前和先前的令牌放入仓库名、Issue 或评论',async t=>{
  const calls = mock(t)
  const auth = session(loginToken)
  const client = github(repo,auth)
  for (const secret of [loginToken,'ghu_previous','ghr_refresh']) {
    assert.throws(()=>github('team/'+secret,auth),/令牌/)
    await assert.rejects(client.issue('建议'+secret,'内容'),/移除/)
    await assert.rejects(client.issue('建议','内容'+secret),/移除/)
    await assert.rejects(client.comment(7,'保留'+secret,'request'),/移除/)
  }
  assert.deepEqual(auth.requested,[])
  assert.equal(calls.length,0)
})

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
    nextPage({repository_selection:'selected',repositories:[{...metadata,id:11}]}),
    nextPage({repository_selection:'all',repositories:[metadata]}))
  const found = []
  await assert.rejects(repositories(loginToken,(name,id)=>found.push([name,id])),/授权范围已变化/)
  assert.deepEqual(found,[])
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
