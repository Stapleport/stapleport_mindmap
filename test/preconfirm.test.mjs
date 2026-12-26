import test from 'node:test'
import assert from 'node:assert/strict'
import { initialBoards, item, children, markdown, archives, contentView } from '../src/core/board/desk-data.ts'
import { apply, Conflict, undoable } from '../src/core/board/desk-store.ts'
import { readerMap } from '../src/mod/reading/library.ts'
import { pairedLayout } from '../src/mod/reading/canvas/geometry.ts'
import { comparisonContext } from '../src/mod/decisions/comparison.ts'
import { sourceHints, iterations, remaining, waiting, parsePlan, decisions, rejectionScope } from '../src/core/board/preconfirm.ts'

const b = initialBoards().find(n=>n.id==='v2')
const [review,restore] = iterations
const req = (prev,target,change)=>({board:prev.id,target,token:crypto.randomUUID(),base:prev.revision,change,reason:''})
const batch = (prev,plan,...pick)=>req(prev,plan.target,{action:'分层确认',plan,pick})
const undo = prev=>apply(prev,req(prev,undoable(prev).focus,{action:'撤销'}))

test('预确认从正式图复制，整段步骤和选中例外只占一版，可原子撤销',()=>{
  const original = structuredClone(b)
  const r = batch(b,review,0,1)
  const next = apply(b,r)
  assert.deepEqual(b,original)
  assert.deepEqual(waiting(b),iterations)
  assert.equal(next.revision,1)
  assert.equal(next.log[0].after.length,5)
  assert.equal(item(next,'review').label,review.label)
  const steps = children(next,'review')
  assert.deepEqual(steps.map(s=>s.label.slice(5)),review.steps)
  assert.equal(children(next,steps[0].id)[0].label,'例外 · '+review.extras[0].text)
  assert.deepEqual(remaining(next,review),[2])
  assert.deepEqual(undo(next).items,b.items)
  assert.deepEqual(remaining(undo(next),review),[0,1,2])
  assert.equal(apply(next,r),next)
  assert.throws(()=>apply(next,{...r,change:{...r.change,pick:[0]}}),Conflict)
})
test('独立处理可先确认，串行步骤未确认时禁止孤立的依赖项',()=>{
  assert.throws(()=>apply(b,batch(b,restore,1)),/依赖/)
  const first = apply(b,batch(b,restore,2))
  assert.deepEqual(remaining(first,restore),[0,1])
  assert.equal(item(first,'restore').label,restore.before)
  assert.equal(children(first,'restore').length,1)
  const second = apply(first,batch(first,restore,0))
  const third = apply(second,batch(second,restore,1))
  assert.equal(children(third,restore.key+'-s2').length,1)
  assert.deepEqual(waiting(third),[review])
  assert.deepEqual(remaining(undo(third),restore),[1])
  assert.deepEqual(undo(third).items,second.items)
})
test('过期预览、重复项、改写原方案、其他图和本窗直接委托无法绕过确认',()=>{
  const next = apply(b,req(b,'review',{action:'修改',text:'已有新稿'}))
  assert.throws(()=>apply(next,batch(b,review,0)),Conflict)
  assert.throws(()=>apply(next,batch(next,review,0)),/原文已变/)
  for (const pick of [[],[0,0],[9],[-1]]) assert.throws(()=>apply(b,batch(b,review,...pick)))
  assert.throws(()=>apply(b,batch(b,{...review,label:'不同的修改'},0)),/原方案/)
  const other={...b,id:'other'}
  assert.throws(()=>apply(other,batch(other,review,0)))
  assert.throws(()=>apply(b,req(b,'review',{action:'委托改字',text:'越权'}),'s',{session:'s',nodes:['review'],board:'v2'}))
})
test('Agent 只能为本节点当前版本编排流程，部分确认后能找回未选内容',()=>{
  const data={board:b.id,node:'root',base:0,title:'临时方案',why:'测试',steps:['甲','乙'],extras:[{step:2,text:'丙'}]}
  const parse = x=>parsePlan(b,item(b,'root'),JSON.stringify({...data,...x}))
  for (const bad of [{node:'other'},{base:1},{label:'改名'},{steps:[],extras:[]},{extras:[{step:3,text:'越界'}]},
    {steps:[1]},{extras:[{step:0,text:'额外',id:'指定编号'}]}]) assert.throws(()=>parse(bad))
  const p=parse({})
  const next=apply(b,batch(b,p,0))
  assert.deepEqual(waiting(next).at(-1),p)
  assert.deepEqual(remaining(next,p),[1])
  assert.equal(children(apply(next,batch(next,p,1)),p.key+'-s2')[0].label,'例外 · 丙')
  assert.equal(waiting(undo(next)).at(-1).key,p.key)
})

const reject = (prev,plan,...pick)=>req(prev,plan.target,{action:'分层拒绝',plan,pick})
test('整组拒绝保留原图和理由，重复请求不写两次，撤销后整组可选',()=>{
  const r={...reject(b,restore,0,1,2),reason:'先保留旧流程'}
  const next=apply(b,r)
  assert.deepEqual(next.items,b.items)
  assert.deepEqual(waiting(next),[review])
  assert.equal(apply(next,r),next)
  assert.throws(()=>apply(next,{...r,change:{...r.change,pick:[2]}}),Conflict)
  assert.throws(()=>apply(next,{...r,reason:'已改理由'}),Conflict)
  assert.throws(()=>apply(next,batch(b,restore,2)),Conflict)
  assert.match(markdown(next),/先保留旧流程/)
  assert.ok(markdown(next).includes(restore.extras[1].text))
  const back=undo(next)
  assert.deepEqual(back.items,b.items)
  assert.deepEqual(remaining(back,restore),[0,1,2])
  assert.doesNotMatch(markdown(back),/undefined/)
})
test('拒绝流程必须处理其依赖项，独立例外仍能确认',()=>{
  assert.throws(()=>apply(b,reject(b,restore,0)),/一并拒绝/)
  const scope=rejectionScope(b,{plan:restore,pick:[0]})
  assert.deepEqual(scope,[0,1])
  const next=apply(b,reject(b,restore,...scope))
  assert.deepEqual(remaining(next,restore),[2])
  const final=apply(next,batch(next,restore,2))
  assert.deepEqual(children(final,'restore').map(n=>n.label),['例外 · '+restore.extras[1].text])
  assert.deepEqual(remaining(undo(final),restore),[2])
})
test('依赖例外可单独拒绝，其他组不受影响，不能再次处理已拒绝项',()=>{
  const next=apply(b,reject(b,restore,1))
  assert.throws(()=>apply(next,batch(next,restore,0,1)),/范围/)
  assert.throws(()=>apply(next,reject(next,restore,1)),/范围/)
  const final=apply(next,batch(next,restore,0,2))
  assert.equal(decisions(final,restore).get(1),'已拒绝')
  assert.equal(decisions(final,restore).get(0),'已生效')
  assert.deepEqual(waiting(final),[review])
})
test('本机编排的方案拒绝后从待确认移除，撤销从记录恢复方案',()=>{
  const p=parsePlan(b,item(b,'root'),JSON.stringify({board:b.id,node:'root',base:0,title:'补充',why:'测试',steps:[],extras:[{step:0,text:'例外'}]}))
  const next=apply(b,reject(b,p,1))
  assert.deepEqual(waiting(next,[p]),iterations)
  assert.deepEqual(waiting(undo(next)).at(-1),p)
})

const park = (prev,id)=>apply(prev,req(prev,id,{action:'归档'}))
const resume = (prev,id,revision)=>apply(prev,req(prev,id,{action:'恢复归档',revision}))

test('整支归档保留上级路径、步骤、例外和备注，刷新不补回，恢复和撤销均保留顺序',()=>{
  let live = apply(b,batch(b,restore,0,1))
  live = apply(live,req(live,'restore',{action:'讨论',text:'保留窗口草稿'}))
  const saved = contentView(structuredClone(park(live,'windows')))
  assert.equal(item(saved,'restore'),undefined)
  assert.deepEqual(waiting(saved),[review])
  const [entry] = archives(saved)
  assert.deepEqual(entry.branch.path.map(n=>n.id),['root','business'])
  assert.equal(entry.branch.nodes.length,live.items.length-saved.items.length)
  assert.ok(entry.branch.nodes.some(n=>n.label.includes(restore.extras[0].text)))
  assert.match(markdown(saved),/保留窗口草稿/)
  assert.match(markdown(saved),/原路径 · 总体架构与业务模块 › 业务模块 › 多窗口对照/)
  assert.deepEqual(undo(saved).items,live.items)
  const back = resume(saved,'windows',3)
  assert.deepEqual(back.items,live.items)
  assert.equal(archives(back).length,0)
  const again = undo(back)
  assert.deepEqual(again.items,saved.items)
  assert.deepEqual(archives(again),[entry])
  assert.deepEqual(undo(again).items,live.items)
})

test('先归档子项再归档父项，恢复不能越级或复用编号，保留期间的其他改动',()=>{
  const one = park(b,'restore')
  const both = park(one,'windows')
  assert.throws(()=>resume(both,'restore',1),/先恢复上级/)
  assert.throws(()=>resume(both,'windows',1),/失效/)
  assert.throws(()=>apply(both,req(both,'root',{action:'新增',id:'restore',text:'同编号'})),/已存在/)
  const updated = apply(both,req(both,'root',{action:'新增',id:'other',text:'别的功能'}))
  const parent = contentView(resume(updated,'windows',2))
  assert.equal(item(parent,'restore'),undefined)
  const back = resume(parent,'restore',1)
  assert.deepEqual(back.items.slice(0,-1),b.items)
  assert.equal(back.items.at(-1).id,'other')
  assert.throws(()=>resume(back,'restore',1),/失效/)
})

test('归档保护根、只读下级和并发版本，已归档步骤不接收新的依赖例外',()=>{
  assert.throws(()=>park(b,'root'),/根节点/)
  const copy = structuredClone(b)
  item(copy,'restore').locked = true
  assert.throws(()=>park(copy,'windows'),/只读/)
  const r = req(b,'windows',{action:'归档'})
  const live = apply(b,batch(b,restore,0))
  assert.throws(()=>apply(live,r),Conflict)
  const saved = park(live,restore.key+'-s2')
  assert.throws(()=>apply(saved,batch(saved,restore,1)),/恢复依赖/)
  const once = apply(b,r)
  assert.equal(apply(once,r),once)
})

test('拒绝保留原图、当时路径、整支和建议，后续改名不会改写历史',()=>{
  const plan = parsePlan(b,item(b,'windows'),JSON.stringify({board:b.id,node:'windows',base:0,title:'补充',why:'测试',steps:[],extras:[{step:0,text:'例外'}]}))
  const denied = apply(b,reject(b,plan,1))
  const next = apply(denied,req(denied,'business',{action:'修改',text:'新标题'}))
  assert.deepEqual(denied.items,b.items)
  assert.equal(next.log[0].branch.path.at(-1).label,'业务模块')
  assert.equal(next.log[0].branch.nodes.length,4)
  assert.equal(archives(next).length,0)
  const [example] = initialBoards()
  const single = apply(example,req(example,'publish',{action:'驳回'}))
  assert.deepEqual(single.log[0].branch.nodes[0],item(example,'publish'))
  assert.ok(single.log[0].branch.nodes[0].proposal)
})

test('旧图归档后恢复预览使用可见上级，保存仍沿原路径还原',()=>{
  const raw = initialBoards()[2]
  const saved = park(raw,'0/0/0')
  const view = contentView(saved)
  assert.equal(archives(view)[0].branch.nodes[0].parent,'0')
  assert.equal(archives(saved)[0].branch.nodes[0].parent,'0/0')
  assert.deepEqual(resume(view,'0/0/0',1).items,contentView(raw).items)
  assert.deepEqual(resume(saved,'0/0/0',1).items,raw.items)
})


test('叶子变为串行流程时，两图仍从同一功能展开，保持同级顺序',()=>{
  const draft = apply(b,batch(b,restore,0,1,2))
  const {parent,before,after} = comparisonContext(b,draft,'restore')
  assert.equal(parent,'windows')
  assert.equal(children(b,before.id).length,0)
  assert.ok(children(draft,after.id).length>0)
  for (const side of [b,draft]) {
    assert.deepEqual(children(side,parent).map(n=>n.id),['follow','pin','restore'])
  }
})

test('归档与恢复沿用相同上级，根节点预览从根开始',()=>{
  const parked = park(b,'windows')
  assert.equal(comparisonContext(b,parked,'windows').parent,'business')
  assert.equal(comparisonContext(parked,b,'windows').parent,'business')
  const renamed = apply(b,req(b,'root',{action:'修改',text:'新的图名'}))
  assert.equal(comparisonContext(b,renamed,'root').parent,'root')
})

test('勾选范围决定候选文件，主流程、附属和独立例外可区分，清空后无标记',()=>{
  const hints = (...pick)=>sourceHints(b,[item(b,'restore')],{plan:restore,pick})
  assert.deepEqual(hints(),[])
  const all = hints(0,1,2)
  assert.deepEqual(all.filter(h=>h.direct).map(h=>h.path),['src/mod/windows/desk-windows.ts'])
  assert.deepEqual(all.filter(h=>!h.direct).map(h=>h.path),['src/mod/windows/desk-sync.ts','src/app/desk.ts'])
  assert.ok(!hints(0,2).some(h=>h.path==='src/app/desk.ts'))
  assert.deepEqual(hints(2),[all[0]])
  const saved = apply(b,batch(b,review,0))
  const rest = sourceHints(saved,[item(saved,'review')],{plan:review,pick:remaining(saved,review)})
  assert.deepEqual(rest.map(h=>h.path),['src/mod/decisions/confirmation.ts','src/core/board/preconfirm.ts','src/app/desk.ts'])
})

test('新增只参考最近的已登记上级，没有对应关系时不给出猜测文件',()=>{
  const add = target=>apply(b,req(b,target,{action:'新增',id:'local',text:'本机例外'}))
  const lookup = board=>sourceHints(board,[item(board,'local')])
  const [child] = lookup(add('follow'))
  assert.equal(child.path,'src/mod/windows/desk-sync.ts')
  assert.equal(child.direct,false)
  assert.match(child.reason,/上级/)
  assert.deepEqual(lookup(add('windows')).map(h=>h.path),['src/mod/windows/'])
  assert.deepEqual(lookup(add('root')),[])
  assert.deepEqual(sourceHints({...b,id:'other'},[item(b,'follow')]),[])
})

test('分支归档和恢复按实际下级去重，不引入已移出的同级文件',()=>{
  const trimmed = park(b,'follow')
  const parked = park(trimmed,'windows')
  const restored = resume(parked,'windows',parked.revision)
  const paths = board=>sourceHints(board,[item(board,'windows'),...children(board,'windows')]).map(h=>h.path)
  assert.deepEqual(paths(trimmed),paths(restored))
  assert.ok(!paths(restored).includes('src/mod/windows/desk-sync.ts'))
  const shared = sourceHints(b,children(b,'decisions')).filter(h=>h.path.endsWith('/desk-store.ts'))
  assert.equal(shared.length,1)
})

test('旧版整支归档不会因内置图补充规则而复活，恢复后才补齐新规则',()=>{
  const saved=park(b,'decisions')
  const entry=saved.log[0]
  entry.branch.nodes=entry.branch.nodes.filter(n=>['decisions','review','commit','conflicts'].includes(n.id))
  entry.branch.nodes[0].label='修改与确认'
  entry.branch.nodes[0].notes=['暂时不用']
  const snapshot=structuredClone(entry)
  const next=contentView(saved)
  assert.ok(!item(next,'decisions') && !item(next,'hints'))
  const back=resume(next,'decisions',1)
  assert.equal(item(back,'hints').parent,'decisions')
  assert.deepEqual(item(back,'decisions').notes,['暂时不用'])
  assert.deepEqual(back.log[0],snapshot)
  assert.ok(!item(undo(back),'hints'))
})
test('升级旧内置方案后沿用已拒绝的范围，仍能确认剩余步骤',()=>{
  const oldPlan={...review,before:'逐条审阅建议，保留讨论',label:'按功能预确认，保留讨论和决定'}
  const old=apply(b,reject(b,review,1))
  old.log[0].batch.plan=oldPlan
  item(old,'review').label=oldPlan.before
  const snapshot=structuredClone(old.log)
  const next=contentView(old)
  assert.equal(item(next,'review').label,review.before)
  assert.deepEqual(next.log,snapshot)
  const plan=waiting(next).find(p=>p.target==='review')
  assert.deepEqual(plan,oldPlan)
  assert.deepEqual(remaining(next,plan),[0,2])
  const done=apply(next,batch(next,plan,0,2))
  assert.equal(decisions(done,plan).get(1),'已拒绝')
  assert.deepEqual(remaining(done,plan),[])
  assert.equal(item(done,'review').label,oldPlan.label)
})

test('预确认沿根路径保留同级，新增、归档与恢复都对齐两图的公共节点',()=>{
  const draft=apply(b,batch(b,restore,0,1,2))
  const saved=park(b,'windows')
  const added=apply(b,req(b,'root',{action:'新增',id:'extra',text:'新的一级分支'}))
  for (const [original,result,target] of [[b,draft,'restore'],[b,saved,'windows'],[saved,b,'windows'],[b,added,'extra']]) {
    const before=readerMap(original).index, after=readerMap(result).index
    const union=after.has(target)?after:before
    for (const width of [310,360,514,760,960]) for (const id of [target,'shell','root']) {
      const opts={focus:union.get(id),width,height:820,spacing:7,measure:(s,f)=>s.length*f,expanded:new Set(),folded:new Set()}
      const {sides,height}=pairedLayout(opts,before,after,target)
      for (const [i,boxes] of sides.entries()) {
        const keys=new Set(boxes.map(b=>b.key))
        assert.equal(boxes.length,keys.size)
        assert.ok(keys.has('root') && keys.has(id) === (i?after:before).has(id))
        assert.equal(keys.has(target),(i?after:before).has(target))
        if (target==='restore') {
          for (const key of ['business','windows','follow']) assert.ok(keys.has(key))
          assert.equal(boxes.filter(b=>!before.has(b.key)).length,i?5:0)
        }
        if (target==='extra') assert.ok(boxes.length<= (id==='shell'?5:4))
        for (const [j,a] of boxes.entries()) {
          assert.equal(a.from?.key,a.node.parent?.id)
          assert.ok(a.y>=a.h/2 && a.y+a.h/2<=height)
          const peer=sides[1-i].find(b=>b.key===a.key)
          if (peer) assert.deepEqual([a.x,a.y],[peer.x,peer.y])
          for (const b of boxes.slice(0,j)) assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2 || Math.abs(a.y-b.y)>=(a.h+b.h)/2)
        }
      }
    }
  }
})

test('单独预确认依赖已有步骤的例外时，直接展开到例外',()=>{
  const main=apply(b,batch(b,restore,0))
  const draft=apply(main,batch(main,restore,1))
  const before=readerMap(main).index, after=readerMap(draft).index
  const opts={focus:after.get('restore'),width:540,height:700,spacing:7,measure:(s,f)=>s.length*f,expanded:new Set(),folded:new Set()}
  const {sides}=pairedLayout(opts,before,after,'restore')
  const extra=sides[1].find(b=>!before.has(b.key))
  assert.equal(extra.from.key,restore.key+'-s2')
  assert.ok(sides[0].some(b=>b.key===extra.from.key))
})
