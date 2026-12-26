import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyBatch} from '../git-batch.ts'
import {makeBatch,stash,describe} from '../git-stage.ts'
import {project,compare} from '../git-review.ts'
import {outline} from '../src/core/board/desk-data.ts'
import {pack} from '../src/core/board/workspace.ts'

const board = outline('Start','Untouched')
board.space = {id:'example',group:'test',root:'home',key:'home'}
const main = project({sha:'a'.repeat(40),workspace:pack([board],board)})
const target = {map:'home',node:'root'}
const batch = makeBatch(main.sha,[
  {...target,op:'add',text:'Book',id:'book'},
  {...target,node:'book',op:'rename',text:'Read'},
  {...target,node:'book',op:'note',text:'Tonight'}
],'  proposal  ')
function tab() {
  const entries = new Map()
  const storage = {
    key:i=>[...entries.keys()][i],get length(){return entries.size},
    setItem:(key,v)=>entries.set(key,v),getItem:key=>entries.get(key)??null,removeItem:key=>entries.delete(key)
  }
  return {entries,storage,get:(id=1,user=2,name='test/repo',legacy)=>stash({repositoryId:id,viewer:async()=>user},name,()=>storage,legacy)}
}

test('仅保存批次，在同一浏览器按账号和仓库编号恢复，仓库改名不影响恢复',async()=>{
  const {entries,get} = tab()
  const first = get()
  assert.equal(await first.restore(),undefined)
  await first.identify()
  assert.ok(first.save(batch))
  assert.deepEqual([...entries.values()],[JSON.stringify(batch)])
  assert.deepEqual([...entries.keys()],['mindmap.git.edits/2/1/2'])
  assert.equal(batch.message,'proposal')
  assert.deepEqual(await get(1,2,'TEST/Repo').restore(),batch)
  assert.deepEqual(await get(1,2,'test/different').restore(),batch)
  for (const other of [get(2),get(1,1),tab().get()]) assert.equal(await other.restore(),undefined)
  assert.ok(first.save())
  assert.equal(entries.size,0)
})

test('旧标签页只迁移已核实账号和仓库的批次，配额不足时保留原件',async()=>{
  const {get,storage,entries} = tab()
  const legacy = tab()
  const oldKey = 'mindmap.git.edits/1/test/repo/1/2'
  legacy.entries.set(oldKey,JSON.stringify(batch))
  const reopen = (user=2)=>get(1,user,'TEST/Repo',()=>legacy.storage)
  assert.equal(await reopen(3).restore(),undefined)
  const write = storage.setItem
  storage.setItem = ()=>{throw Error('quota')}
  const full = reopen()
  assert.deepEqual(await full.restore(),batch)
  assert.equal(full.persisted,false)
  assert.equal(entries.size,0)
  assert.equal(legacy.entries.size,1)
  storage.setItem = write
  assert.deepEqual(await reopen().restore(),batch)
  assert.equal(legacy.entries.size,0)
  assert.deepEqual(await get().restore(),batch)
})

test('同仓库有两份不同暂存时保留两份，需明确处理旧版才可写入',async()=>{
  const {get} = tab()
  const existing = get()
  await existing.identify()
  existing.save(batch)
  const legacy = tab()
  const previous = JSON.stringify({...batch,message:'earlier'})
  legacy.entries.set('mindmap.git.edits/1/test/repo/1/2',previous)
  const both = get(1,2,'test/repo',()=>legacy.storage)
  assert.deepEqual(await both.restore(),batch)
  assert.equal(both.previous,previous)
  assert.throws(()=>both.save(),/旧版暂存/)
  assert.throws(()=>both.save(batch),/旧版暂存/)
  assert.equal(legacy.entries.size,1)
  both.clearLegacy()
  assert.equal(legacy.entries.size,0)
  assert.equal(both.previous,null)
  assert.deepEqual(await get().restore(),batch)
  assert.ok(both.save())
})

test('另一窗口更新或清除批次后，旧窗口禁止写入、发送和删除',async()=>{
  const {get} = tab()
  const a = get(), b = get()
  await Promise.all([a.identify(),b.identify()])
  a.save(batch)
  assert.throws(()=>b.save(batch),/其他窗口/)
  const next = get()
  await next.restore()
  const revision = {...batch,message:'new'}
  next.save(revision)
  assert.throws(()=>a.assertCurrent(),/其他窗口/)
  assert.throws(()=>a.save(),/其他窗口/)
  assert.throws(()=>a.save(batch),/其他窗口/)
  assert.deepEqual(await get().restore(),revision)
  next.save()
  assert.throws(()=>a.save(batch),/其他窗口/)
  assert.equal(await get().restore(),undefined)
})

test('无效身份、凭据或配额问题不能覆盖已有暂存',async()=>{
  const {get,storage} = tab()
  for (const id of [0,-1,'2',NaN]) {
    for (const invalid of [get(1,id),get(id)]) {
      await invalid.identify()
      assert.equal(invalid.save(batch),false)
    }
  }
  const s = get()
  await s.identify()
  s.save(batch)
  assert.throws(()=>s.save({...batch,message:['github','pat','x'.repeat(16)].join('_')}),/令牌/)
  storage.setItem = ()=>{throw Error('quota')}
  assert.equal(s.save({...batch,message:'too much'}),false)
  assert.deepEqual(await get().restore(),batch)
})

test('存储不可用或未核实身份时不落盘，拒绝损坏的暂存',async()=>{
  const {entries,get} = tab()
  const s = get()
  assert.equal(s.save(batch),false)
  const offline = stash({repositoryId:3,viewer:async()=>{throw Error()}},'test/repo',()=>{throw Error()})
  await offline.identify()
  assert.equal(offline.save(batch),false)
  await s.identify()
  s.save(batch)
  entries.set([...entries.keys()][0],'{}')
  const corrupt = get()
  await assert.rejects(corrupt.restore(),/无法恢复/)
  assert.equal(corrupt.retained,false)
  await corrupt.identify()
  assert.equal(corrupt.save(batch),false)
  assert.equal([...entries.values()][0],'{}')
})

test('审阅按顺序显示新增和重命名，基于原始提交核验整个提案',()=>{
  const data = applyBatch(main.data,batch)
  const proposed = project({sha:'b'.repeat(40),workspace:data})
  const diff = compare(main,proposed,batch)
  assert.match(diff.before,/Book[\s\S]*Read/)
  assert.match(diff.after,/Tonight/)
  assert.equal(describe(main,batch.edits)[0].before,'home / Start')
  assert.throws(()=>compare(main,proposed,{...batch,baseCommit:proposed.sha}),/主分支/)
  assert.throws(()=>compare(main,main,batch),/没有变化/)
  data.maps[0].revision++
  assert.throws(()=>compare(main,proposed,batch),/不一致/)
})

test('改名后改回原文不能提交空提案',()=>{
  const empty = makeBatch(main.sha,['Intermediate','Start'].map(text=>({...target,op:'rename',text})))
  assert.throws(()=>compare(main,{...main,sha:'b'.repeat(40)},empty),/没有变化/)
})
