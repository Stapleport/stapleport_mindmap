import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildIndex, validateIndex, moduleTask, publishedReview } from '../architecture.mjs'
import { template } from '../src/core/audit/audit.ts'
import { role, defaultView, separate, sends, receives } from '../src/mod/windows/window-layout.ts'
import { relationsFor, fileTarget, descriptions, modules, impact, dependencies, changed, auditScope } from '../src/core/project/v2-project.ts'
import { initialBoards, item, contentView } from '../src/core/board/desk-data.ts'
import { iterations, groups, sourceHints } from '../src/core/board/preconfirm.ts'
import { apply, Conflict } from '../src/core/board/desk-store.ts'
const files = buildIndex()
const boards = initialBoards().map(contentView)
const board = boards.find(b=>b.id==='v2')
const windows = modules.find(m=>m.id==='windows')
test('带查询参数导入的浏览器模块仍追溯到同一份源码',()=>{
  const {imports}=files.find(f=>f.path==='test/server.test.mjs')
  assert.ok(imports.includes('src/core/board/remote.ts'))
  assert.ok(imports.every(file=>!file.includes('?')))
})
test('模块报告只发布定位，资料变化需复查，错误引文阻止发布',async()=>{
  const t = await moduleTask(files,windows)
  const r = template(t)
  r.summary = '检查范围'
  r.next = '重跑'
  for (const c of r.checks) Object.assign(c,{claim:'有入口',status:'符合',impact:'跟随',action:'复核',retest:'三窗',
    refs:[{section:'D2.1',line:1,quote:t.docs[1].text.split('\n')[0]}]})
  const review = publishedReview(t,r)
  assert.equal(review.checks[0].locations[0].path,'src/mod/windows/desk-sync.ts')
  assert.ok(!JSON.stringify(review).includes(r.checks[0].refs[0].quote))
  assert.equal(publishedReview({...t,id:'next'},r),null)
  r.checks[0].refs[0].quote = '不存在'
  assert.throws(()=>publishedReview(t,r),/引文与原文不符/)
})
test('迭代图包含唯一节点、可访问的设计原文、函数和测试',()=>{
  assert.equal(board.items.length,new Set(board.items.map(n=>n.id)).size)
  for (const m of modules) {
    const [id,node] = m.design.split('&node=')
    assert.ok(item(boards.find(b=>b.id===id),node))
    assert.ok(m.tests.length)
    for (const [check] of m.checks) assert.equal(item(board,check).parent,m.id)
  }
  assert.ok(files.every(f=>!('text' in f) && f.digest.length===64))
})
test('拒绝逆向引用、循环、未登记文件和失效的函数定位',()=>{
  const alter = (path,patch)=>files.map(f=>f.path===path?{...f,...patch}:f)
  assert.throws(()=>validateIndex(alter('src/mod/windows/desk-sync.ts',{imports:['src/mod/decisions/desk-review.ts']})),/逆向/)
  assert.throws(()=>validateIndex(alter('src/mod/windows/window-layout.ts',{imports:['src/mod/windows/window-layout.ts']})),/循环/)
  assert.throws(()=>validateIndex([...files,{path:'src/new.ts',imports:[] }]),/分层/)
  assert.throws(()=>validateIndex(alter('src/mod/windows/desk-sync.ts',{symbols:[]})),/实现入口/)
})
test('业务模块不能越界引用同层实现，共用界面不能依赖业务',()=>{
  const inject = (from,to)=>validateIndex(files.map(f=>f.path===from?{...f,imports:[to]}:f))
  assert.throws(()=>inject('src/mod/windows/desk-windows.ts','src/mod/decisions/desk-review.ts'),/跨目录/)
  assert.throws(()=>inject('src/shared/ui/controls.ts','src/mod/windows/window-layout.ts'),/跨目录/)
  assert.throws(()=>inject('src/core/board/desk-data.ts','src/mod/reading/sample.ts'),/跨目录/)
  assert.throws(()=>inject('src/mod/windows/desk-windows.ts','src/mod/reading/canvas/focus.ts'),/跨目录/)
})
test('源码根目录不能散放实现或资源，六个需求模块各有实际目录',()=>{
  for (const m of modules) assert.ok(m.files.some(p=>p.startsWith('src/mod/'+m.id+'/')))
  for (const f of files.filter(f=>f.path.startsWith('src/'))) {
    assert.match(f.path,/^src\/(app|mod|core|shared)\//)
    const flat = 'src/'+f.path.split('/').at(-1)
    assert.throws(()=>validateIndex([...files,{...f,path:flat}]),/源码目录与分层不符/)
  }
})
test('反查区分直接归属和间接影响，单条审计不带无关文件',()=>{
  const result = impact(files,'src/mod/windows/desk-sync.ts')
  assert.deepEqual(result.direct.map(m=>m.id),['windows'])
  assert.ok(result.related.some(m=>m.id==='decisions'))
  assert.ok(result.callers.includes('src/app/desk.ts'))
  assert.ok(result.tests.includes('test/project.test.mjs'))
  const scope = auditScope(files,windows,'pin')
  assert.equal(scope.criteria.length,1)
  assert.match(scope.doc.text,/receives L\d+/)
  assert.doesNotMatch(scope.doc.text,/desk-sync|desk-windows/)
})
test('验收记录支持旧稿保护、按关联检测变化和撤销',()=>{
  const c = windows.checks[1]
  const sources = dependencies(files,windows,c)
  const request = {board:'v2',target:'pin',base:0,token:'1',reason:'',change:{action:'验收',result:'偏差',note:'未跟随',sources}}
  const saved = apply(board,request)
  assert.throws(()=>apply(saved,{...request,token:'2'}),Conflict)
  const {verification:v,label} = item(saved,'pin')
  const diff = path=>changed(v,label,dependencies(files.map(f=>f.path===path?{...f,digest:'new'}:f),windows,c))
  assert.deepEqual(diff('src/mod/reading/guide/reading.ts'),[])
  assert.deepEqual(diff('src/mod/windows/window-layout.ts'),['src/mod/windows/window-layout.ts'])
  assert.deepEqual(changed(v,'新文字',sources),['规则文字'])
  const undo = apply(saved,{...request,token:'2',base:1,change:{action:'撤销'}})
  assert.deepEqual(undo.items,board.items)
})
test('分窗只共享选择，视野独立，固定只发，独立不收发',()=>{
  const start = {view:defaultView(),selected:'windows',pane:'full',mode:'独立',tab:'review'}
  const split = separate(start,'inspector','audit')
  split.view.open.push('pin')
  assert.equal(split.selected,start.selected)
  assert.equal(split.tab,'audit')
  assert.deepEqual(start.view.open,[])
  assert.equal(split.mode,'跟随')
  assert.deepEqual(['跟随','固定','独立'].map(m=>[sends(m),receives(m)]),[[true,true],[true,false],[false,false]])
})
test('目录覆盖每个工程文件，共享入口保留当前需求，辅助文件只定位到所属模块',()=>{
  for (const f of files) assert.ok(fileTarget(f.path),f.path)
  for (const m of modules) for (const [id,,file,fn] of m.checks) {
    assert.equal(fileTarget(file,id),id)
    assert.ok(descriptions[fn],id)
  }
  assert.equal(fileTarget('src/core/board/desk-store.ts','commit'),'commit')
  assert.equal(fileTarget('src/mod/reading/desk-map.ts','windows'),'windows')
  assert.equal(fileTarget('src/mod/reading/desk-map.ts','reading'),'reading')
  assert.equal(fileTarget('src/mod/reading/desk-map.ts','follow'),'windows')
  assert.equal(fileTarget('untracked'),undefined)
})
test('从目录拆出脑图不改变原目录和文件位置',()=>{
  const s={surface:'files',file:'src/mod/windows/desk-sync.ts',folder:'src/mod/windows/',selected:'follow',tab:'evidence',pane:'full',view:defaultView()}
  const other=separate(s,'graph')
  assert.equal(other.surface,'map')
  assert.equal(other.selected,s.selected)
  assert.equal(s.surface,'files')
  assert.equal(s.file,'src/mod/windows/desk-sync.ts')
})
test('工作台的函数关系能双向定位，共享实现和测试只列实际归属',()=>{
  assert.equal(relationsFor().length,modules.flatMap(m=>m.checks).length)
  for (const m of modules) {
    assert.deepEqual(relationsFor(m.id).map(b=>b.id),m.checks.map(c=>c[0]))
    for (const [id,,path] of m.checks)
      assert.ok(relationsFor(undefined,path).some(b=>b.id===id && b.check?.[2]===path))
  }
  const links = relationsFor(undefined,'src/mod/reading/desk-map.ts')
  assert.deepEqual(links.map(b=>b.id),['reading','windows'])
  assert.ok(links.every(b=>!b.check))
  assert.ok(relationsFor(undefined,'test/project.test.mjs').every(b=>!b.check))
  assert.equal(fileTarget('architecture.mjs','delivery'),'release')
  assert.equal(relationsFor(undefined,'missing.ts').length,0)
})
test('工作台拆出审计窗保留文件，布局调整只影响本窗',()=>{
  const state={surface:'studio',pane:'full',view:defaultView(),selected:'follow',tab:'audit',file:windows.checks[0][2]}
  assert.equal(role(state,true),'工作台')
  const split=separate(state,'inspector')
  assert.equal(role(split,true),'AI 审计')
  assert.equal(split.file,state.file)
  split.view.sourceWidth=240
  assert.equal(state.view.sourceWidth,0)
  assert.equal(separate(state,'graph').surface,'map')
})

test('内置方案的预确认候选路径来自实际工程索引',()=>{
  for (const plan of iterations) {
    const hints = sourceHints(board,[item(board,plan.target)],{plan,pick:groups(plan)})
    assert.ok(hints.some(h=>!h.direct))
    for (const h of hints) assert.ok(files.some(f=>f.path===h.path),h.path)
  }
})
