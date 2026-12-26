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
  return {entries,get:(id=1,user=2,name='test/repo')=>stash({repositoryId:id,viewer:async()=>user},name,()=>storage)}
}

test('暂存仅记录未发操作和说明，按当前标签页、登录账号和仓库身份恢复',async()=>{
  const {entries,get} = tab()
  const first = get()
  assert.equal(await first.restore(),undefined)
  await first.identify()
  assert.ok(first.save(batch))
  assert.deepEqual([...entries.values()],[JSON.stringify(batch)])
  assert.equal(batch.message,'proposal')
  assert.deepEqual(await get(1,2,'TEST/Repo').restore(),batch)
  for (const other of [get(2),get(1,1),get(1,2,'test/different'),tab().get()]) assert.equal(await other.restore(),undefined)
  assert.ok(first.save())
  assert.equal(entries.size,0)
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
