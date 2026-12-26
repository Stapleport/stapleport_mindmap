import test from 'node:test'
import assert from 'node:assert/strict'
import { contentView, initialBoards, snapshot, outline, item, markdown, pathOf, parseProposal, task, pending } from '../src/core/board/desk-data.ts'
import { apply, Conflict, undoable } from '../src/core/board/desk-store.ts'

const [seed, conflict, purpose, view] = initialBoards()
function req(b, target, action, extra = {}) {
  return { token: crypto.randomUUID(), board:b.id, base:b.revision, target, change:{action, ...extra}, reason:'试用' }
}
const edit = (b, target, text) => apply(b, req(b,target,'修改',{ text }))
const undo = b => apply(b, req(b,undoable(b).focus,'撤销'))
const approve = (b, target) => apply(b, req(b,target,'采纳',{text:item(b,target).proposal.text}))

test('真实设计图保留节点、顺序与权限，忽略展示字段，确定区只读', () => {
  for (const [board,size] of [[purpose,52],[view,42]]) {
    const { original } = board.snapshot
    assert.equal(board.items.length,size)
    function compare(raw,id) {
      const n = item(board,id)
      assert.equal(n.label,id!=='0' ? raw.label : board===purpose ? '产品定位与设计原则' : '脑图布局与交互')
      assert.ok(!('grade' in n))
      assert.equal(n.zone,raw.zone)
      assert.equal(board.items.filter(x => x.parent === id).length,raw.children.length)
      raw.children.forEach((child,i) => compare(child,id+'/'+i))
      if (n.locked) assert.throws(() => edit(board,id,'改字'),/只读/)
    }
    compare(original.root,'0')
    const n = board.items.find(x=> x.parent && !x.locked)
    const copy = edit(board,n.id,'在本机修改')
    assert.deepEqual(copy.snapshot.original,original)
    assert.deepEqual(undo(copy).items,board.items)
  }
})
test('已存工作区按内容展示，保留原件、鉴权、撤销和原来的节点编号', () => {
  const saved = structuredClone(purpose)
  saved.snapshot.report = '旧版 · 确定区只读'
  const changed = edit(saved,'0/0/0','改过的方法')
  const b = contentView(changed)
  assert.deepEqual(b.items.filter(n=>n.parent==='0').map(n=>n.label),['改过的方法','主旨','定位','设计原则'])
  assert.equal(item(b,'0/1/0').locked,true)
  assert.throws(()=>edit(b,'0/1/0','改字'),/只读/)
  assert.equal(contentView(b),b)
  assert.equal(b.revision,1)
  assert.equal(b.log,changed.log)
  assert.doesNotMatch(markdown(b)+task(b,item(b,'0/1/0'))+b.snapshot.report,/待定区|确定区/)
  assert.equal(item(changed,'0/0/0').parent,'0/0')
  assert.deepEqual(contentView(undo(changed)).items,contentView(purpose).items)
  const noted = apply(saved,req(saved,'0/0','讨论',{text:'保留的讨论'}))
  assert.deepEqual(item(contentView(noted),'0/0').notes,['保留的讨论'])
})
test('同名普通节点和新增内容不受旧目录规则影响', () => {
  const mine = outline('常规','确定区\n  定制\n待定区')
  assert.equal(contentView(mine),mine)
  const tree = snapshot({ label:'产品',children:[{ label:'常规',children:[{ label:'定制',children:[] }] }] })
  assert.deepEqual(contentView(tree).items,tree.items)
  const named = snapshot({label:'产品',children:[{label:'确定区',zone:'confirmed',children:[{label:'常规',children:[{label:'示例',children:[]}]}]}]})
  assert.deepEqual(contentView(named).items.map(n=>n.label),['产品','常规','示例'])
  const plus = apply(purpose,req(purpose,'0/0','新增',{id:'mine',text:'定制'}))
  assert.equal(item(contentView(plus),'mine').parent,'0')
  assert.equal(item(contentView(plus),'mine').label,'定制')
})
test('未知语义保留原件并只读，损坏输入拒绝保存', () => {
  const raw = { label:'分支',children:[], hidden:['驳回'], summaries:[], links:[], detail:9 }
  const b = snapshot(raw)
  assert.match(b.snapshot.report,/detail/)
  assert.deepEqual(b.snapshot.original,raw)
  assert.throws(()=>edit(b,'0','改字'),/只读/)
  assert.throws(()=>snapshot({label:'缺下级'}))
  assert.throws(()=>outline('问题','    跳级'))
})
test('缩进大纲保留归属，添加再撤销不改其他分支', () => {
  const b = outline('问题','一\n  例外\n二')
  assert.deepEqual(pathOf(b,b.items[2]).map(x => x.label),['问题','一','例外'])
  const next = apply(b,req(b,'root','新增',{id:'extra',text:'第三条'}))
  assert.equal(item(next,'extra').parent,'root')
  assert.deepEqual(undo(next).items,b.items)
  assert.equal(undoable(undo(next)),undefined)
  assert.equal(undo(edit(b,'root','新问题')).question,'问题')
})
test('采纳一项只改一个节点，旧请求去重，另一窗口不能用旧稿覆盖', () => {
  const r = req(seed,'publish','采纳',{text:'提前确认'})
  const saved = apply(seed,r)
  assert.equal(saved.items.filter(pending).length,2)
  assert.equal(apply(saved,r),saved)
  assert.throws(()=>apply(saved,{...r,change:{...r.change,text:'不同内容'}}),Conflict)
  assert.throws(()=>apply(saved,req(seed,'publish','修改',{text:'旧稿'})),Conflict)
  assert.equal(item(saved,'publish').label,'提前确认')
  assert.match(markdown(saved),/提前确认（采纳）/)
})
test('每次决定有独立快照，讨论及连续撤销可回到原稿并保留历史', () => {
  const a = approve(conflict,'guard')
  const b = edit(a,'guard','再改')
  const c = apply(b,req(b,'guard','讨论',{text:'请解释'}))
  assert.deepEqual(c.log[0],a.log[0])
  assert.equal(c.log[1].after[0].notes,undefined)
  const d = undo(undo(undo(c)))
  assert.deepEqual(d.items,conflict.items)
  assert.equal(d.revision,6)
  assert.deepEqual(d.log.slice(-3).map(e=>e.undo),[3,2,1])
})
test('暂缓保留未决，驳回后同一提案不可重提，撤销恢复原记录', () => {
  const held = apply(seed,req(seed,'publish','暂缓'))
  assert.ok(pending(item(held,'publish')))
  const denied = apply(held,req(held,'publish','驳回'))
  const node = item(denied,'publish')
  assert.ok(!pending(node))
  const raw = JSON.stringify({...node.proposal,base:2,id:denied.id,node:'publish'})
  assert.throws(()=>parseProposal(denied,node,raw),/驳回/)
  assert.ok(pending(item(undo(denied),'publish')))
})
test('委托仅放行同会话、同图、指定节点的改字', () => {
  const r = req(seed,'goal','委托改字',{text:'明确目标'})
  const grant = {session:'session',board:seed.id,nodes:['goal']}
  for (const g of [undefined,{...grant,board:'conflict'},{...grant,nodes:['scope']},{...grant,session:'expired'}]) {
    assert.throws(()=>apply(seed,r,'session',g),/委托/)
  }
  assert.throws(()=>apply(seed,r,undefined,grant),/委托/)
  assert.match(apply(seed,r,'session',grant).log[0].actor,/委托/)
  assert.throws(()=>apply(seed,{...r,target:'publish'},'session',{...grant,nodes:['publish']}),/委托/)
})
test('外部建议绑定版本、脑图及节点，导入不会直接改写内容', () => {
  const n = item(seed,'goal')
  const t = task(seed,n)
  const data = JSON.parse(t.slice(t.indexOf('{')))
  for (const update of [{base:20},{id:'conflict'},{node:'publish'},{text:''},{action:'删除子树'}]) {
    assert.throws(()=>parseProposal(seed,n,JSON.stringify({...data,...update})))
  }
  const proposal = parseProposal(seed,n,JSON.stringify(data))
  const next = apply(seed,req(seed,'goal','提案',{proposal}))
  assert.equal(item(next,'goal').label,n.label)
  assert.equal(item(approve(next,'goal'),'goal').label,proposal.text)
})
test('片段变化仅标记对应结论，不复活已处理建议', () => {
  function attach(b,digest) {
    return apply(b,req(b,'guard','依据',{evidence:{digest,path:'save.ts',excerpt:'取证'}}))
  }
  const a = attach(approve(conflict,'guard'),'1')
  assert.equal(item(attach(a,'1'),'guard').state,'采纳')
  const b = attach(a,'2')
  assert.deepEqual(b.items.filter(x=>x.state==='待复核').map(x=>x.id),['guard'])
  assert.equal(item(b,'guard').proposal,undefined)
  assert.deepEqual(undo(b).items,a.items)
})
