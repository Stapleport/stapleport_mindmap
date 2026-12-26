import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { writeWorkspace } from '../workspace.mjs'
import { pack, workspaceBoards } from '../src/core/board/workspace.ts'

const script=fileURLToPath(new URL('../server/ssh.mjs',import.meta.url))
const posix=process.platform==='win32'?test.skip:test
const open=directory=>({id:0,op:'open',args:{directory}})
const edit=board=>({board,target:'root',base:0,token:crypto.randomUUID(),reason:'核对',change:{action:'讨论',text:'第一条备注'}})
const line=value=>JSON.stringify(value)+'\n'

function fixture(t) {
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'ssh-工程 ')))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
function run(input) {
  const child=spawnSync(process.execPath,[script,'--stdio'],{input,encoding:'utf8',timeout:15000,maxBuffer:32*1024*1024})
  assert.equal(child.status,0,child.stderr || child.error?.message)
  assert.equal(child.stderr,'')
  return child.stdout.trimEnd().split('\n').map(row=>JSON.parse(row))
}
function session(directory,...operations) {
  return run(line(open(directory))+operations.map(([op,args],i)=>line({id:i+1,op,args})).join(''))
}

test('SSH 入口只允许无终端的 --stdio',()=>{
  for (const args of [[script],[script,'--stdio','extra'],['--import','data:text/javascript,process.stdin.isTTY=true',script,'--stdio']]) {
    const child=spawnSync(process.execPath,args,{encoding:'utf8',timeout:10000})
    assert.equal(child.status,1)
    assert.equal(child.stdout,'')
    assert.match(child.stderr,/--stdio/)
  }
})

posix('SSH 首次只生成本项目的空白图，保存后重连可读，重试幂等并拒绝旧版本',t=>{
  const dir=fixture(t)
  const path=join(dir,'.mindmap')
  const [opened,head,list]=session(dir,['head'],['list'])
  assert.deepEqual(opened,{id:0,status:200,data:{directory:dir,created:true}})
  const {root}=head.data
  assert.deepEqual(head.data,{host:'SSH · '+basename(dir),root,versions:[[root,0]]})
  assert.equal(list.data.length,1)
  assert.deepEqual(list.data[0].items,[{id:'root',label:basename(dir),locked:false}])
  assert.deepEqual(readdirSync(dir),['.mindmap'])
  assert.equal(readFileSync(join(path,'.gitignore'),'utf8'),'*\n')
  assert.equal(statSync(path).mode & 0o777,0o700)
  const change=edit(root)
  const [reopened,first,retry,stale,missing]=session(dir,['commit',change],['commit',change],['commit',edit(root)],['read','absent'])
  assert.deepEqual(reopened.data,{directory:dir,created:false})
  assert.equal(first.data.revision,1)
  assert.deepEqual(retry.data,first.data)
  assert.equal(stale.status,409)
  assert.deepEqual(stale.data.latest,first.data)
  assert.equal(missing.status,404)
  const files=readdirSync(path,{recursive:true})
  function snapshot() {
    return files.map(file=>{
      const info=statSync(join(path,file))
      assert.equal(info.mode & 0o777,info.isDirectory()?0o700:0o600)
      return [file,info.ino,info.mtimeMs,info.size]
    })
  }
  const before=snapshot()
  const [,read,locate,resolve,fallback,vector]=session(dir,['read',root],['map.locate',{q:'root'}],
    ['map.resolve',{q:'root'}],['map.resolve',{q:'备注有什么影响'}],['map.locate',{q:'备注',mode:'vector'}])
  assert.deepEqual(read.data.items[0].notes,['第一条备注'])
  assert.equal(locate.data.hits[0].node,'root')
  assert.equal(resolve.data.route,'exact')
  assert.equal(fallback.data.route,'lexical')
  assert.equal(vector.status,400)
  assert.deepEqual(snapshot(),before)
})

posix('SSH 复用已展开的工作区，禁止切换工程与跨工程写入',t=>{
  const a=fixture(t), b=fixture(t)
  const [,head,blocked,unknown,after]=session(a,['head'],['open',{directory:b}],['workspace.list'],['head'])
  assert.equal(blocked.status,400)
  assert.equal(unknown.status,400)
  assert.deepEqual(head.data,after.data)
  assert.deepEqual(readdirSync(b),[])
  const [,other,rejected]=session(b,['head'],['commit',edit(head.data.root)])
  assert.notEqual(other.data.root,head.data.root)
  assert.equal(rejected.status,400)
  const existing=fixture(t)
  const boards=workspaceBoards()
  writeWorkspace(pack(boards,boards[0]),join(existing,'.mindmap'))
  const [result,seed]=session(existing,['head'])
  assert.equal(result.data.created,false)
  assert.equal(seed.data.root,'home')
  assert.equal(seed.data.versions.length,boards.length)
  assert.deepEqual(readdirSync(join(existing,'.mindmap')).sort(),['bindings.json','maps','workspace.json'])
})

posix('SSH 拒绝异常路径、符号链接与损坏工程，保持已有文件不变',t=>{
  const dir=fixture(t), target=fixture(t)
  symlinkSync(target,join(dir,'alias'))
  mkdirSync(join(target,'child'))
  for (const path of ['/', '.',dir+'/',dir+'/../'+basename(dir),join(dir,'missing'),join(dir,'alias','child')])
    assert.notEqual(session(path)[0].status,200,path)
  assert.deepEqual(readdirSync(join(target,'child')),[])
  symlinkSync(target,join(dir,'.mindmap'))
  assert.equal(session(dir)[0].status,400)
  assert.deepEqual(readdirSync(target),['child'])
  const path=join(target,'.mindmap')
  mkdirSync(path)
  writeFileSync(join(path,'workspace.json'),'existing')
  assert.notEqual(session(target)[0].status,200)
  assert.deepEqual(readdirSync(path),['workspace.json'])
  assert.equal(readFileSync(join(path,'workspace.json'),'utf8'),'existing')
})

posix('SSH 已建立会话也会拒绝被替换的工程目录',async t=>{
  const dir=fixture(t)
  const child=spawn(process.execPath,[script,'--stdio'])
  t.after(()=>child.kill())
  const done=once(child,'close')
  const reader=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  child.stdin.write(line(open(dir)))
  assert.equal(JSON.parse((await reader.next()).value).status,200)
  renameSync(join(dir,'.mindmap'),join(dir,'moved'))
  mkdirSync(join(dir,'.mindmap'))
  child.stdin.end(line({id:1,op:'commit',args:edit('invalid')}))
  const response=JSON.parse((await reader.next()).value)
  assert.match(response.data.error,/目录已变/)
  assert.equal((await done)[0],0)
  assert.deepEqual(readdirSync(join(dir,'.mindmap')),[])
})

posix('SSH 首次必须打开目录，拒绝超长行和无效 JSON，断线不执行残缺请求',t=>{
  const dir=fixture(t)
  assert.equal(run(line({id:1,op:'head'})+line(open(dir)))[0].status,400)
  assert.equal(run('x'.repeat(1024*1024+1)+'\n')[0].status,413)
  assert.equal(run('{\n')[0].status,400)
  assert.deepEqual(readdirSync(dir),[])
  const [,head]=session(dir,['head'])
  const commit={id:1,op:'commit',args:edit(head.data.root)}
  assert.equal(run(line(open(dir))+JSON.stringify(commit)).length,1)
  assert.equal(session(dir,['head'])[1].data.versions[0][1],0)
})
