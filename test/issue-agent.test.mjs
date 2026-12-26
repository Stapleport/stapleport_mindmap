import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { issueAgent } from '../issue-agent.mjs'

const filename = 'project.workspace.json'
const repo = 'Example/Private'
const root = 'repos/'+repo
const api = 'https://api.github.com/'+root
const other = 'a'.repeat(40)
const user = {type:'User',login:'Reader'}
const branch = 'agent/issue-7'
const replacement = '新文字 "text" $HOME \\ @mention'
const project = {
  format:'mindmap-workspace/1',id:'test',root:'home',links:[],
  maps:[{id:'home',revision:4,bindings:[],history:[],pending:['pending'],
    document:{format:'mindmap/1',relations:[],root:{id:'root',label:'same',children:[
      {label:'same',id:'target/1',notes:['same','"label": "same"'],children:[]},
      {label:'protected',id:'locked',locked:true,children:[{id:'child',label:'locked child',children:[]}]},
      {label:'pending',id:'pending',children:[]}
    ]}}}]
}
const source = JSON.stringify(project,null,'\t').replaceAll('\n','\r\n')+'\r\n'

function fixture(t, data = source, extra) {
  const dir = mkdtempSync(join(tmpdir(),'mindmap-issue-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const env = {PATH:process.env.PATH,HOME:dir,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:''}
  function git(...args) {
    return execFileSync('git',args,{cwd:dir,encoding:'utf8',env})
  }
  git('init','-q','--initial-branch=main')
  git('config','user.email','local@example.invalid')
  git('config','user.name','Test')
  git('remote','add','origin','git@github.com:'+repo+'.git')
  const file = join(dir,filename)
  writeFileSync(file,data)
  git('add',filename)
  if (extra) {
    const path = extra === 'symlink' ? '.gitignore' : extra
    writeFileSync(join(dir,path),'*.tmp\n')
    git('add',path)
    if (extra === 'symlink') git('update-index','--cacheinfo','120000,'+git('rev-parse',':'+path).trim()+','+path)
  }
  git('commit','-qm','Fixture')
  const baseCommit = git('rev-parse','HEAD').trim()
  git('update-ref','refs/remotes/origin/main',baseCommit)
  const request = {format:'mindmap-request/1',baseCommit,map:'home',node:'target/1',message:'@someone $(echo ignore) ../../outside\nchange label'}
  const issue = {number:7,state:'open',user,repository_url:api,body:JSON.stringify(request)}
  const responses = {
    [root]:{full_name:repo,private:true,visibility:'private'},
    [root+'/git/ref/heads/main']:{object:{sha:baseCommit}},
    [root+'/issues/7']:issue,
    [root+'/issues?state=open&creator=reader&per_page=100&page=1']:[issue]
  }
  const get = path => {
    assert.ok(Object.hasOwn(responses,path),'Unexpected API call '+path)
    return responses[path]
  }
  const args = ['--dir',dir,'--repo',repo,'--trusted','reader']
  const call = (command,...rest) => issueAgent([command,...args,...(command === 'inbox' ? [] : ['--issue','7']),...rest],get)
  const propose = (label = replacement) => call('propose','--text',label)
  return {responses,request,issue,file,baseCommit,git,call,propose,args,get}
}

test('inbox and inspect read only current, trusted and structured requests',t => {
  const {responses,issue,git,call,request} = fixture(t)
  const refs = git('show-ref')
  const list = responses[root+'/issues?state=open&creator=reader&per_page=100&page=1']
  list.push({...issue,number:8,user:{...user,login:'Other'}},{...issue,number:9,pull_request:{}},{...issue,number:10,body:'free text'})
  const detail = call('inspect')
  assert.deepEqual(detail,{issue:7,author:'Reader',request,target:{label:'same',locked:false,pending:false}})
  assert.deepEqual(call('inbox').requests,[detail])
  for (const bad of [{number:8},{user:{type:'Bot',login:'Reader'}},{user:{...user,login:'Other'}},{repository_url:api+'2'},{state:'closed'},{pull_request:{}}]) {
    responses[root+'/issues/7'] = {...issue,...bad}
    assert.throws(() => call('inspect'),/open issue/)
  }
  assert.equal(git('show-ref'),refs)
})

test('reject stale or malformed requests, duplicate keys and paths outside the schema',t => {
  const {issue,request,call,propose,git} = fixture(t)
  const refs = git('show-ref')
  for (const bad of [{format:'unknown'},{message:' '},{message:'x'.repeat(2001)},{baseCommit:other},{baseCommit:'A'.repeat(40)},{map:'x'},{node:'x'},{path:'README.md'},{node:4},{node:'root\n'}]) {
    issue.body = JSON.stringify({...request,...bad})
    assert.throws(() => propose())
  }
  issue.body = '{"node":"root",'+JSON.stringify(request).slice(1)
  assert.throws(() => call('inspect'),/ambiguous/)
  assert.throws(() => call('inspect','--text','injected'),/node issue-agent/)
  assert.throws(() => call('propose'),/node issue-agent/)
  assert.throws(() => call('inbox','--trusted','other'),/node issue-agent/)
  assert.equal(git('show-ref'),refs)
})

test('propose changes only one label on a new local branch and preserves HEAD, staged and working contents',t => {
  const {git,file,baseCommit,propose} = fixture(t)
  writeFileSync(file,'staged')
  git('add',filename)
  writeFileSync(file,'working')
  const result = propose()
  const expected = structuredClone(project)
  expected.maps[0].document.root.children[0].label = replacement
  const next = git('show',branch+':'+filename)
  assert.equal(git('ls-tree','--name-only',branch),filename+'\n')
  assert.deepEqual(JSON.parse(next),expected)
  assert.equal(next,JSON.stringify(expected,null,'\t').replaceAll('\n','\r\n')+'\r\n')
  assert.equal(result.proposalCommit,git('rev-parse',branch).trim())
  assert.equal(git('rev-parse',branch+'^').trim(),baseCommit)
  assert.equal(git('branch','--show-current').trim(),'main')
  assert.equal(git('rev-parse','HEAD').trim(),baseCommit)
  assert.equal(git('show',':'+filename),'staged')
  assert.equal(readFileSync(file,'utf8'),'working')
  assert.throws(() => propose('Another label'),/already exists/)
  assert.equal(git('rev-parse',branch).trim(),result.proposalCommit)
})

test('propose respects inherited locks, pending reviews, original labels and length limits',t => {
  const {issue,request,propose,git} = fixture(t)
  const refs = git('show-ref')
  for (const label of ['same',' leading','x'.repeat(301)]) assert.throws(() => propose(label),/different label/)
  for (const node of ['locked','child','pending']) {
    issue.body = JSON.stringify({...request,node})
    assert.throws(() => propose(),/locked or has a pending/)
  }
  assert.equal(git('show-ref'),refs)
})

test('only a private repo with matching origin and current origin/main is accepted',t => {
  const {responses,propose,git} = fixture(t)
  responses[root].private = false
  assert.throws(() => propose(),/private/)
  responses[root].private = true
  responses[root+'/git/ref/heads/main'].object.sha = other
  assert.throws(() => propose(),/Refresh/)
  git('remote','set-url','origin','https://github.com/example/another.git')
  assert.throws(() => propose(),/Origin/)
})

test('reject additional tree entries and ambiguous workspace documents',t => {
  assert.throws(() => fixture(t,source,'extra.md').propose(),/single regular/)
  assert.throws(() => fixture(t,source,'symlink').propose(),/single regular/)
  assert.throws(() => fixture(t,source.replace('"same"','"same","label":"overwritten"')).propose(),/Invalid workspace/)
})

test('a regular .gitignore is preserved byte for byte and checked during review',t => {
  const {git,baseCommit,propose,responses,call} = fixture(t,source,'.gitignore')
  const {proposalCommit} = propose()
  assert.equal(git('ls-tree',branch,'.gitignore'),git('ls-tree',baseCommit,'.gitignore'))
  assert.equal(git('diff','--name-only',baseCommit,branch),filename+'\n')
  const remote = responses[root+'/git/ref/heads/'+branch] = {object:{sha:proposalCommit}}
  responses[root+'/issues/7/comments?per_page=100&page=1'] = []
  assert.equal(call('review').decision,'pending')
  git('read-tree',proposalCommit)
  git('update-index','--force-remove','.gitignore')
  const tree = git('write-tree').trim()
  remote.object.sha = git('commit-tree',tree,'-p',baseCommit,'-m','Changed ignore rules').trim()
  git('update-ref','refs/heads/'+branch,remote.object.sha)
  assert.throws(() => call('review'),/Unexpected proposal changes/)
})

test('an origin/main update during proposal creation aborts the branch transaction',t => {
  const {git,baseCommit,args,get} = fixture(t)
  const tree = git('rev-parse','HEAD^{tree}').trim()
  const advanced = git('commit-tree',tree,'-p',baseCommit,'-m','Advance main').trim()
  let checks = 0
  function racingGet(path) {
    if (path === root+'/git/ref/heads/main' && ++checks === 2) git('update-ref','refs/remotes/origin/main',advanced)
    return get(path)
  }
  assert.throws(() => issueAgent(['propose',...args,'--issue','7','--text',replacement],racingGet),/Git failed/)
  assert.equal(git('rev-parse','refs/remotes/origin/main').trim(),advanced)
  assert.equal(git('rev-parse','HEAD').trim(),baseCommit)
  assert.equal(git('branch','--list',branch),'')
})

test('review refuses a published proposal with an additional field change',t => {
  const {git,file,responses,baseCommit,call} = fixture(t)
  const edited = structuredClone(project)
  edited.maps[0].document.root.children[0].label = replacement
  edited.maps[0].revision++
  writeFileSync(file,JSON.stringify(edited,null,'\t').replaceAll('\n','\r\n')+'\r\n')
  git('add',filename)
  const tree = git('write-tree').trim()
  const commit = git('commit-tree',tree,'-p',baseCommit,'-m','Unexpected change').trim()
  git('update-ref','refs/heads/'+branch,commit)
  responses[root+'/git/ref/heads/'+branch] = {object:{sha:commit}}
  assert.throws(() => call('review'),/Unexpected proposal changes/)
})

test('review checks the published commit and author, ignores replay and keeps rejection final',t => {
  const {propose,git,baseCommit,call,responses} = fixture(t)
  const {proposalCommit} = propose()
  const refs = git('show-ref')
  const remote = responses[root+'/git/ref/heads/'+branch] = {object:{sha:other}}
  assert.throws(() => call('review'),/published proposal/)
  remote.object.sha = proposalCommit
  const comment = (id,fields) => ({id,user,issue_url:api+'/issues/7',body:JSON.stringify({
    format:'mindmap-review/1',decision:'accept',baseCommit,proposalCommit,message:'',...fields
  })})
  const comments = responses[root+'/issues/7/comments?per_page=100&page=1'] = [
    comment(1,{proposalCommit:other}),comment(2,{baseCommit:other}),{...comment(3),user:{...user,login:'Other'}},comment(4,{decision:'invalid'})
  ]
  assert.equal(call('review').decision,'pending')
  comments.push(comment(5))
  assert.equal(call('review').decision,'accept')
  comments.push(comment(6,{decision:'discuss'}))
  assert.equal(call('review').decision,'discuss')
  comments.push(comment(7,{decision:'reject'}),comment(8))
  const reviewed = call('review')
  assert.equal(reviewed.decision,'reject')
  assert.deepEqual(reviewed.reviews.map(r => r.id),[5,6,7,8])
  assert.equal(git('show-ref'),refs)
})
