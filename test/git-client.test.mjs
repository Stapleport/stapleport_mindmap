import { test } from 'node:test'
import assert from 'node:assert/strict'
import { github } from '../git-client.ts'

const repo = 'example-team/map_demo'
const base = 'https://api.github.com/repos/'+repo
const token = 'github_pat_fixture'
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
  const first = Response.json([{...issue,user:{}},{number:2,pull_request:{}}],{headers:{Link:'<https://other.invalid/stolen>; rel="next"'}})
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
