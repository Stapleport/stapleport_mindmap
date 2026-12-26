import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildPages,openPages} from '../git-pages.ts'
import {changeBranches,filterTree,initialBranches,logicKey,logicTree,revealBranch,treeView} from '../src/mod/engineering/logic-tree.ts'

const child = (map,target='r')=>({kind:'child',map,target})
const reference = map=>({...child(map),kind:'reference'})
const node = (id,parent='r',...links)=>({id,label:id,parent,links})
const board = (key,...items)=>({id:'document/'+key,space:{id:'demo',key},items:[{id:'r',label:key},...items]})
const targets = (...boards)=>new Map(boards.map(b=>[b.space.key,b]))
const labels = view=>view.rows.map(row=>row.entry.label)
const depths = view=>view.rows.map(row=>row.level)

function outline(home,boards=targets(home),options={}) {
  const tree = logicTree(home,boards,{catalog:true,...options})
  const state = {branches:initialBranches(tree)}
  const read = ()=>treeView(tree,state,options.missing)
  const step = (name,id)=>changeBranches(read(),state,name,id)
  return {tree,state,read,step}
}

test('选中时打开当前路径和下一级，加号每次只多一级，减号从最深处收至根',()=>{
  const home = board('home',node('a'),node('b'),node('c','a'),node('d','b'),node('e','c'),node('f','d'),node('g','e'))
  const {state,read,step} = outline(home)
  assert.deepEqual(labels(read()),['home','a','c','b','d'])
  step('expand')
  assert.deepEqual(labels(read()),['home','a','c','e','b','d','f'])
  step('expand')
  assert.deepEqual(depths(read()),[0,1,2,3,4,1,2,3])
  assert.equal(read().expand.length,0)
  step('collapse')
  assert.deepEqual(depths(read()),[0,1,2,3,1,2,3])
  step('collapse')
  assert.deepEqual(depths(read()),[0,1,2,1,2])
  step('collapse')
  assert.deepEqual(labels(read()),['home','a','b'])
  step('collapse')
  assert.deepEqual(labels(read()),['home'])
  assert.equal(read().collapse.length,0)
  revealBranch(state,['r','a','c'])
  assert.deepEqual(labels(read()),['home','a','c','e','b'])
  step('collapse','a')
  assert.deepEqual(labels(read()),['home','a','b'])
  step('expand')
  assert.deepEqual(labels(read()),['home','a','c','b','d'])
})

test('总览全部是子图入口时保留各自的摘要和实际目标，跨图及重复挂载的编号互不冲突',()=>{
  const home = board('home',node('x','r',child('a')),node('y','r',child('b')),node('z','r',child('a')))
  const a = board('a',node('x'),node('step','x'))
  const b = board('b',node('x'),node('other','x'))
  const maps = targets(home,a,b)
  const before = structuredClone(maps)
  const {read,step} = outline(home,maps)
  const previews = read().rows.map(r=>r.entry).filter(e=>e.preview)
  assert.deepEqual(labels(read()),['home','x','x','y','x','z','x'])
  assert.equal(new Set(read().rows.map(r=>r.entry.id)).size,7)
  assert.deepEqual(previews.map(e=>e.preview),[a,b,a].map(b=>({map:b.space.key,board:b.id,node:'x'})))
  step('expand',previews[0].id)
  assert.deepEqual(labels(read()),['home','x','x','step','y','x','z','x'])
  step('collapse','y')
  assert.deepEqual(labels(read()),['home','x','x','step','y','z','x'])
  assert.deepEqual(maps,before)
})

test('本图孩子和子图目标下一层并列，继续深入时跳过引用、坏链接和循环挂接',()=>{
  const home = board('home',node('entry','r',child('a','target'),reference('ignored'),child('broken')),node('own','entry'))
  const a = board('a',node('target'),node('not-under-target'),node('nested','target',child('b')))
  const b = board('b',node('deep','r',reference('ignored'),child('home'),child('a')))
  const maps = targets(home,a,b,board('ignored',node('irrelevant')))
  const {read,step} = outline(home,maps)
  assert.deepEqual(labels(read()),['home','entry','own','nested'])
  assert.deepEqual(read().rows.at(-1).entry.preview,{map:'a',board:a.id,node:'nested'})
  step('expand')
  assert.deepEqual(labels(read()),['home','entry','own','nested','deep'])
  assert.deepEqual(read().rows.at(-1).entry.preview,{map:'b',board:b.id,node:'deep'})
  assert.equal(read().expand.length,0)
  assert.deepEqual(labels(outline(home,maps,{local:true}).read()),['home','entry','own'])
})

test('按图读取只加载下一层缺失且可见的板，重绘时即使临时 board.id 变化也只前进一级',async ()=>{
  const sha = 'a'.repeat(40)
  const part = (id,...children)=>({id,label:id,children})
  const page = (id,...items)=>({id,revision:0,document:{format:'mindmap/1',root:part('r',...items),relations:[]}})
  const workspace = {
    format:'mindmap-workspace/1',root:'home',id:'demo',
    maps:[
      page('home',part('a'),part('b'),part('c')),
      page('guide',...Array.from({length:7},(_,i)=>part('part'+i,part('step'+i,part('more'+i))))),
      page('closed',part('unused',part('hidden'))),
      page('reference',part('skip',part('ref'))),
      page('full',part('complete'))
    ],
    links:[
      {from:'home',node:'a',...child('guide')},{from:'home',node:'b',...child('closed')},
      {from:'home',node:'c',...child('full')},{from:'guide',node:'part0',...reference('reference')}
    ]
  }
  const {index,pages} = await buildPages(workspace,sha)
  const slots = []
  const book = await openPages(index,sha,async slot=>{slots.push(slot);return pages[Number(slot)]},()=>assert.fail('不应读取工程包'))
  const home = book.main.boards.get('home')
  const {read,step,state} = outline(home,book.main.boards,{missing:book.missing})
  assert.equal(read().rows.filter(r=>r.entry.preview?.map==='guide').length,6)
  step('collapse','b')
  step('collapse','a')
  revealBranch(state,['r','a'])
  assert.deepEqual(slots,[])
  assert.deepEqual(step('expand'),['guide'])
  assert.deepEqual(labels(read()).slice(-3),['b','c','complete'])
  await Promise.all(state.pending.keys.map(book.ensure))
  const fresh = book.main.boards.get('home')
  assert.notEqual(fresh.id,home.id)
  assert.equal(logicKey(fresh,true),logicKey(home,true))
  assert.notEqual(logicKey(fresh,false),logicKey(home,false))
  const tree = logicTree(fresh,book.main.boards,{catalog:true,missing:book.missing})
  const view = treeView(tree,state,book.missing)
  assert.deepEqual(slots,['001'])
  assert.equal(state.pending,undefined)
  assert.deepEqual(labels(view).slice(-6),['part6','step6','b','unused','c','complete'])
  assert.equal(Math.max(...depths(view)),3)
  assert.equal(view.rows[2].entry.preview.board,book.main.boards.get('guide').id)
})

test('手动读取可重试，只打开指定预览，不自动展开同图其他分支',()=>{
  const home = board('home',node('entry','r',child('guide')))
  const missing = new Map([['guide',5]])
  const guide = board('guide',node('a'),node('b'))
  const {read,state,step} = outline(home,targets(home,guide),{missing})
  const id = read().rows[2].entry.id
  assert.deepEqual(step('expand',id),['guide'])
  assert.deepEqual(step('expand',id),['guide'])
  assert.deepEqual(labels(read()),['home','entry','a','b'])
  guide.items.push(node('x','a'),node('y','b'))
  missing.clear()
  const tree = logicTree(home,targets(home,guide),{catalog:true,missing})
  assert.deepEqual(labels(treeView(tree,state,missing)),['home','entry','a','x','b'])
})

test('筛选显示匹配项及祖先，临时逐层收展不影响原树、不发起分图读取',()=>{
  const home = board('home',node('entry','r',child('a')),node('other'),node('leaf','other'))
  const a = board('a',node('chapter'))
  const {tree,state,read,step} = outline(home,targets(home,a),{missing:new Map([['a',5]])})
  step('collapse')
  const result = filterTree(tree,state.branches,e=>e.label==='chapter')
  const filtered = ()=>treeView(result.tree,result)
  assert.deepEqual(labels(filtered()),['home','entry','chapter'])
  assert.equal(filtered().expand.length,0)
  changeBranches(filtered(),result,'collapse')
  assert.deepEqual(labels(filtered()),['home','entry'])
  assert.deepEqual(changeBranches(filtered(),result,'expand'),[])
  assert.deepEqual(labels(filtered()),['home','entry','chapter'])
  assert.deepEqual(labels(read()),['home','entry','other'])
  assert.equal(filterTree(tree,state.branches,()=>false).tree,undefined)
})

test('大板只默认打开当前路径，仍可逐层展开整个可见层',()=>{
  const home = board('home',...Array.from({length:100},(_,i)=>node('entry'+i,'r',child('guide'))))
  const {state,read,step} = outline(home,targets(home,board('guide',node('chapter'))))
  assert.equal(read().rows.length,101)
  revealBranch(state,['r','entry50'])
  assert.equal(read().rows.length,102)
  step('expand')
  assert.equal(read().rows.length,201)
})
