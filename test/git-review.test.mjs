import {test} from 'node:test'
import assert from 'node:assert/strict'
import {project,requestFor,parseRequest,compare,review} from '../git-review.ts'
import {outline} from '../src/core/board/desk-data.ts'
import {pack} from '../src/core/board/workspace.ts'

const board = outline('Root','Child')
board.space = {id:'example',group:'test',root:'home',key:'home'}
const raw = pack([board],board)
function snapshot(label,edit=()=>{},sha='b'.repeat(40)) {
  const workspace = structuredClone(raw)
  workspace.maps[0].document.root.label = label
  edit(workspace)
  return project({sha,workspace})
}
const base = snapshot('Root',()=>{},'a'.repeat(40))
const next = snapshot('New')
const request = requestFor(base.sha,base.boards.get('home'),'root','  change this ')

test('Issue 针对工程包中的图和节点，忽略普通 Issue 或无效请求',()=>{
  assert.deepEqual(parseRequest(JSON.stringify(request)),{format:'mindmap-request/1',map:'home',node:'root',message:'change this',baseCommit:base.sha})
  for (const patch of [{map:' '},{baseCommit:'1'},{message:''},{message:'x'.repeat(2001)},{extra:42},{node:1}])
    assert.equal(parseRequest(JSON.stringify({...request,...patch})),undefined)
  assert.equal(parseRequest('ordinary issue'),undefined)
  assert.throws(()=>requestFor(base.sha,board,'root',' '))
})
test('审阅仅接受指定节点的文字变化，反馈绑定两端提交',()=>{
  const diff = compare(base,next,request)
  assert.deepEqual(diff,{before:'Root',after:'New',baseCommit:base.sha,proposalCommit:next.sha})
  assert.deepEqual(review(diff,'accept',''),{format:'mindmap-review/1',decision:'accept',baseCommit:base.sha,proposalCommit:next.sha,message:''})
  assert.throws(()=>review(diff,'discuss','  '))
  assert.throws(()=>compare(base,base,request))
  assert.throws(()=>compare(next,base,request),/已变化/)
})
test('拒绝锁定、待审、夹带其他节点或额外字段的变化',()=>{
  const edit = fn=>snapshot('New',d=>fn(d.maps[0]))
  for (const extra of [edit(m=>m.revision++),edit(m=>m.extra=true),edit(m=>m.document.root.children[0].label='Surprise')])
    assert.throws(()=>compare(base,extra,request),/其他改动/)
  for (const mutate of [d=>d.maps[0].document.root.locked=true,d=>d.maps[0].pending=['root']])
    assert.throws(()=>compare(snapshot('Root',mutate,base.sha),next,request),/已锁定/)
  assert.equal(base.data.maps[0].document.root.label,'Root')
})
