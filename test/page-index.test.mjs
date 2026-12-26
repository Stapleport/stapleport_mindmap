import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageIndex } from '../page-index.mjs'
import { buildPages } from '../git-pages.ts'

const repo = 'Example/Private'
const root = 'repos/'+repo
const branch = 'mindmap-pages'
const ref = 'refs/heads/'+branch
const tracking = 'refs/remotes/origin/'+branch
const main = 'refs/remotes/origin/main'
const mainAPI = root+'/git/ref/heads/main'
const pagesAPI = root+'/git/matching-refs/heads/'+branch
const filename = 'project.workspace.json'
const other = 'a'.repeat(40)
const project = {
  format:'mindmap-workspace/1',id:'test',root:'home',links:[],
  maps:['home','details'].map((id,i) => ({
    id,revision:1,bindings:[],history:[],pending:[],
    document:{format:'mindmap/1',relations:[],root:{id:'node'+i,label:'私有标签 '+i,children:[]}}
  }))
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'mindmap-pages-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const env = {PATH:process.env.PATH,HOME:dir,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_ALLOW_PROTOCOL:''}
  const run = (args,input) => execFileSync('git',args,{cwd:dir,encoding:'utf8',env,input})
  const git = (...args) => run(args)
  git('init','-q','--initial-branch=main')
  git('config','user.email','local@example.invalid')
  git('config','user.name','Test')
  git('remote','add','origin','git@github.com:'+repo+'.git')
  const file = join(dir,filename)
  writeFileSync(join(dir,'.gitignore'),'ignored.tmp\n')
  git('add','.gitignore')
  const responses = {
    [root]:{private:true,visibility:'private',full_name:repo},
    [pagesAPI]:[]
  }
  function advance(source = JSON.stringify(project,null,2)+'\n') {
    writeFileSync(file,source)
    git('add',filename)
    git('commit','--allow-empty','-qm','Main fixture')
    const sha = git('rev-parse','HEAD').trim()
    git('update-ref',main,sha)
    responses[mainAPI] = {ref:'refs/heads/main',object:{type:'commit',sha}}
    return sha
  }
  const base = advance()
  function publish(sha) {
    git('update-ref',tracking,sha)
    responses[pagesAPI] = [{ref,object:{type:'commit',sha}}]
  }
  function get(path) {
    assert.ok(Object.hasOwn(responses,path),'Unexpected GitHub GET '+path)
    return responses[path]
  }
  const args = ['--dir',dir,'--repo',repo,'--commit',base]
  const call = (reader = get) => pageIndex([...args.slice(0,-1),git('rev-parse',main).trim()],reader)
  return {dir,file,base,git,run,responses,args,get,call,advance,publish}
}

test('an orphan snapshot contains only the exact UTF-8 index and maps from the specified main',async t => {
  const {file,base,git,call,publish,responses} = fixture(t)
  responses[pagesAPI] = [{ref:ref+'-backup',object:{sha:other}}]
  writeFileSync(file,'staged')
  git('add',filename)
  writeFileSync(file,'working')
  const result = await call()
  const commit = git('rev-parse',ref).trim()
  const {index} = await buildPages(project,base)
  const entries = {'index.json':index,'maps/000.json':project.maps[0],'maps/001.json':project.maps[1]}
  assert.equal(git('ls-tree','-r','--name-only',ref),Object.keys(entries).join('\n')+'\n')
  let bytes = 0
  for (const [path,value] of Object.entries(entries)) {
    const text = git('show',ref+':'+path)
    assert.equal(text,JSON.stringify(value)+'\n')
    bytes += Buffer.byteLength(text)
  }
  assert.deepEqual(result,{branch,commit,base,maps:2,bytes,updated:true})
  assert.equal(git('rev-list','--parents','-n','1',ref).trim(),commit)
  assert.equal(git('branch','--show-current').trim(),'main')
  assert.equal(git('rev-parse','HEAD').trim(),base)
  assert.equal(git('show',':'+filename),'staged')
  assert.equal(readFileSync(file,'utf8'),'working')
  assert.equal(git('for-each-ref','--format=%(refname)',tracking),'')
  assert.deepEqual(await call(),{...result,updated:false})
  publish(commit)
  assert.deepEqual(await call(),{...result,updated:false})
})

test('new snapshots advance only from the published pages tip and preserve unpublished work',async t => {
  const {git,call,advance,publish} = fixture(t)
  const first = await call()
  const base = advance(JSON.stringify(project).replace('私有标签 1','新版'))
  await assert.rejects(call(),/unpublished/)
  assert.equal(git('rev-parse',ref).trim(),first.commit)
  publish(first.commit)
  git('branch','-m',branch,'saved-first')
  const second = await call()
  assert.equal(second.base,base)
  assert.equal(git('rev-list','--parents','-n','1',ref).trim(),second.commit+' '+first.commit)
  assert.deepEqual(await call(),{...second,updated:false})
  publish(second.commit)
  git('update-ref',ref,first.commit)
  assert.deepEqual(await call(),second)
  assert.equal(git('rev-parse',ref).trim(),second.commit)
  assert.equal(git('rev-parse','main').trim(),base)
})

test('arguments, origin pull and push URLs and private repository identity are all checked',async t => {
  const {git,args,dir,base,call,responses} = fixture(t)
  const refs = git('show-ref')
  for (const invalid of [
    [...args,'--push','yes'],[...args.slice(0,4),'--dir',dir],
    ['--dir','.',...args.slice(2)],['--dir',dir,'--repo','Example/..','--commit',base],
    [...args.slice(0,-1),'main']
  ]) await assert.rejects(pageIndex(invalid,() => assert.fail('Unexpected GET')),/node page-index|Invalid repository/)
  const metadata = responses[root]
  for (const bad of [{private:false},{visibility:'internal'},{full_name:'Other/Private'}]) {
    responses[root] = {...metadata,...bad}
    await assert.rejects(call(),/private/)
  }
  responses[root] = metadata
  git('remote','set-url','--push','origin','https://secret@github.com/'+repo)
  await assert.rejects(call(),{message:'Origin does not match --repo'})
  git('remote','set-url','--push','origin','https://github.com/'+repo)
  git('remote','set-url','--add','--push','origin','https://github.com/other/repo')
  await assert.rejects(call(),/Origin/)
  git('remote','set-url','origin','git@github.com:Other/Private')
  await assert.rejects(call(),/Origin/)
  assert.equal(git('show-ref'),refs)
})

test('main must be current, with an unambiguous regular workspace and no other project files',async t => {
  const {dir,git,call,advance,args,get,responses} = fixture(t)
  responses[mainAPI].object.sha = other
  await assert.rejects(call(),/origin\/main/)
  advance(JSON.stringify(project).replace('"id":"test"','"id":"test","id":"ambiguous"'))
  await assert.rejects(pageIndex(args,get),/origin\/main/)
  await assert.rejects(call(),/Invalid workspace/)
  git('update-index','--cacheinfo','120000,'+git('rev-parse',':.gitignore').trim()+',.gitignore')
  advance()
  await assert.rejects(call(),/single regular/)
  git('add','.gitignore')
  writeFileSync(join(dir,'extra.md'),'private data')
  git('add','extra.md')
  advance()
  await assert.rejects(call(),/single regular/)
  assert.equal(git('branch','--list',branch),'')
})

test('missing and stale origin tracking refs, malformed API results and unrelated branches stop publication',async t => {
  const {base,git,call,responses,publish} = fixture(t)
  responses[pagesAPI] = {}
  await assert.rejects(call(),/branch list/)
  responses[pagesAPI] = [{ref,object:{sha:base}}]
  await assert.rejects(call(),/Refresh origin\/mindmap-pages/)
  publish(base)
  await assert.rejects(call(),/existing mindmap-pages tree/)
  responses[pagesAPI] = []
  await assert.rejects(call(),/Refresh origin\/mindmap-pages/)
  assert.equal(git('branch','--list',branch),'')
})

test('an existing pages branch with a valid index but an extra file is left intact',async t => {
  const {base,git,run,call,publish} = fixture(t)
  const first = await call()
  const tree = run(['mktree','-z'],git('ls-tree','-z',first.commit)+git('ls-tree','-z',base,'.gitignore')).trim()
  const unrelated = git('commit-tree',tree,'-p',first.commit,'-m','Other work').trim()
  publish(unrelated)
  git('update-ref',ref,unrelated)
  const refs = git('show-ref')
  await assert.rejects(call(),/existing mindmap-pages tree/)
  assert.equal(git('show-ref'),refs)
})

test('checked out and symbolic page branches are protected',async t => {
  const {git,call} = fixture(t)
  const first = await call()
  git('switch','-q',branch)
  await assert.rejects(call(),/checked out/)
  assert.equal(git('rev-parse','HEAD').trim(),first.commit)
  git('switch','-q','main')
  git('symbolic-ref',ref,'refs/heads/main')
  await assert.rejects(call(),/direct commit refs/)
  assert.equal(git('symbolic-ref',ref).trim(),'refs/heads/main')
  git('symbolic-ref',ref,'refs/heads/missing')
  await assert.rejects(call(),/direct commit refs/)
  assert.equal(git('symbolic-ref',ref).trim(),'refs/heads/missing')
})

test('remote main and pages races abort before creating the branch',async t => {
  const {git,call,get} = fixture(t)
  for (const api of [mainAPI,pagesAPI]) {
    let reads = 0
    const moved = api === mainAPI ? {object:{sha:other}} : [{ref,object:{sha:other}}]
    await assert.rejects(call(async path => path === api && ++reads === 2 ? moved : get(path)),/Refresh/)
    assert.equal(git('branch','--list',branch),'')
  }
})

test('a single ref transaction checks main, the pages tracking ref and the local branch',async t => {
  for (const name of [main,tracking,ref]) {
    const {git,call,get} = fixture(t)
    const moved = git('commit-tree',git('rev-parse','HEAD^{tree}').trim(),'-m','Concurrent work').trim()
    let reads = 0
    await assert.rejects(call(path => {
      if (path === pagesAPI && ++reads === 2) git('update-ref',name,moved)
      return get(path)
    }),/Git failed/)
    assert.equal(git('rev-parse',name).trim(),moved)
    if (name !== ref) assert.equal(git('branch','--list',branch),'')
  }
})

test('upgrade a verified pre-directory index on the same main without adding unbound files',async t=>{
  const {git,run,advance,call,publish} = fixture(t)
  const data = structuredClone(project)
  data.maps[1].bindings.push({node:'node1',file:'src/a.ts',symbol:'hello',tests:['test/a.ts']})
  const base = advance(JSON.stringify(data))
  const {index,files} = await buildPages(data,base)
  const first = await call()
  assert.deepEqual(JSON.parse(git('show',first.commit+':files.json')),files)
  delete index.sources
  const blob = run(['hash-object','-w','--stdin'],JSON.stringify(index)+'\n').trim()
  const tree = run(['mktree','-z'],'100644 blob '+blob+'\tindex.json\0'+git('ls-tree','-z',first.commit,'maps')).trim()
  const legacy = git('commit-tree',tree,'-m','Legacy index').trim()
  publish(legacy)
  git('update-ref',ref,legacy)
  const upgraded = await call()
  assert.equal(git('rev-parse',upgraded.commit+'^').trim(),legacy)
  assert.equal(git('rev-parse',upgraded.commit+'^{tree}').trim(),git('rev-parse',first.commit+'^{tree}').trim())
  assert.equal(git('rev-parse','main').trim(),base)
})
