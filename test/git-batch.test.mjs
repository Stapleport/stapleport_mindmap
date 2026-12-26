import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyBatch,batchBody,parseBatch} from '../git-batch.ts'
import {unpack} from '../src/core/board/workspace.ts'

const node = (id,children=[])=>({id,label:id,children})
function workspace() {
  const map = (id,children=[])=>({id,revision:4,document:{format:'mindmap/1',root:node('root',children),relations:[]}})
  const home = map('home',[node('draft',[node('item')]),node('keep')])
  home.history = [{revision:4,focus:'keep',action:'修改',time:42}]
  home.pending = []
  home.extra = {version:2}
  return {format:'mindmap-workspace/1',id:'example',root:'home',extra:['preserve'],links:[],
    maps:[home,map('docs/guide'),map('other')]}
}
const batch = (...edits)=>({format:'mindmap-batch/1',baseCommit:'a'.repeat(40),message:'修改书展指南',edits})
const at = {map:'home',node:'draft'}
const rename = {...at,op:'rename',text:'展位'}
const add = {...at,op:'add',id:'new',text:'预定'}
const note = {...at,op:'note',text:'已讨论'}
const bind = {...at,op:'bind',file:'src/guide.ts',symbol:'check'}
const link = {...at,op:'link',kind:'child',targetMap:'docs/guide',target:'root'}
const archive = {...at,op:'archive'}

test('逐项应用后直接返回工程包，保留原始历史及额外字段，两次重放完全一致',()=>{
  const data = workspace()
  const edits = batch(
    add,{...rename,node:'new'},{...note,node:'new'},{...bind,node:'new'},{...link,node:'new'},
    {...link,map:'docs/guide',node:'root',targetMap:'home',target:'new',kind:'reference'},
    {...archive,node:'item'}
  )
  const before = structuredClone({data,edits})
  const expected = workspace()
  expected.maps[0].document.root.children[0].children = [{id:'new',label:'展位',notes:['已讨论'],children:[]}]
  expected.maps[0].bindings = [{node:'new',file:'src/guide.ts',symbol:'check',tests:[]}]
  expected.links = [
    {from:'home',node:'new',kind:'child',map:'docs/guide',target:'root'},
    {from:'docs/guide',node:'root',kind:'reference',map:'home',target:'new'}
  ]
  const result = applyBatch(data,edits)
  assert.deepEqual(result,expected)
  assert.equal(unpack(result).length,3)
  assert.equal(JSON.stringify(applyBatch(data,parseBatch(batchBody(edits)))),JSON.stringify(result))
  result.maps[0].history[0].time = 99
  assert.deepEqual({data,edits},before)
})

test('Issue 仅接受完整 JSON，正确区分字符串中的引号、冒号和转义重复键',()=>{
  const request = batch({...note,text:'a\\b "text": ["a:b"]\n第二行'})
  const body = batchBody(request)
  assert.equal(body,JSON.stringify(request))
  assert.deepEqual(parseBatch(JSON.stringify(request,null,2)),request)
  for (const text of [null,'ordinary issue','null','[]','{','{}',body+'{}',
    body.replace('"format"', '"format":"old","format"'),
    body.replace('"op"', '"\\u006fp":"archive","op"'),
    body.replace('"node"', '"node":{"node":1},"node"')
  ]) assert.equal(parseBatch(text),undefined)
})

test('字段、操作、标识符、虚拟目录和内容长度在解析、生成及重放时使用同一规则',()=>{
  const valid = batch(rename)
  const patches = [{format:'mindmap-request/1'},{extra:true},{message:' '},{message:'x'.repeat(2001)},
    {baseCommit:'1'},{baseCommit:'x'.repeat(40)},{baseCommit:1},{edits:null},{edits:[]}]
  const edits = [null,[],{}, {...rename,op:'remove'},{...rename,node:'@folder/docs'},
    {...rename,node:1},{...rename,map:''},{...rename,text:' '},{...rename,text:'x'.repeat(301)},
    {...add,id:'@folder/a'},{...add,id:'x'.repeat(201)},{...add,text:false},
    {...note,text:'x'.repeat(2001)},{...note,text:' x'},{...note,text:'x\0y'},
    {...link,kind:'other'},{...link,target:'@folder/home'},{...link,targetMap:'home'},
    {...bind,symbol:''},{...bind,symbol:'x'.repeat(201)},{...archive,text:'x'}]
  for (const request of [...patches.map(p=>({...valid,...p})),...edits.map(e=>batch(e))]) {
    assert.throws(()=>batchBody(request))
    assert.throws(()=>applyBatch(workspace(),request))
    assert.equal(parseBatch(JSON.stringify(request)),undefined)
  }
})

test('按紧凑 Issue 正文限制到 60000 个字符，操作最多 200 项',()=>{
  const request = batch(...Array.from({length:200},(_,i)=>({...note,text:'备注'+i})))
  assert.deepEqual(parseBatch(batchBody(request)),request)
  request.edits.push(note)
  assert.throws(()=>batchBody(request),/200/)
  request.edits = Array.from({length:29},()=>({...note,text:'文'.repeat(1950)}))
  const last = {...note,text:'x'}
  request.edits.push(last)
  last.text += 'x'.repeat(60000-JSON.stringify(request).length)
  assert.equal(batchBody(request).length,60000)
  assert.deepEqual(parseBatch(batchBody(request)),request)
  last.text += 'x'
  assert.throws(()=>batchBody(request),/60000/)
  assert.equal(parseBatch(JSON.stringify(request)),undefined)
})

test('拒绝不安全的绑定路径，同一节点可绑定一个文件中的不同实现',()=>{
  for (const file of ['/etc/hosts','C:/src/a.ts','..\\a.ts','../a.ts','a/../b','a//b','src/',
    './src','src/./a.ts','src/\nb.ts','file://src/x','x'.repeat(501)])
    assert.throws(()=>batchBody(batch({...bind,file})))
  const data = applyBatch(workspace(),batch(bind,{...bind,symbol:'verify'}))
  assert.equal(data.maps[0].bindings.length,2)
  assert.throws(()=>applyBatch(data,batch(bind)),/绑定重复/)
})

test('兼容省略可选字段的工程，旧备注原文保留且禁止重复追加',()=>{
  const data = workspace()
  const map = data.maps[0]
  delete map.history
  delete map.pending
  delete map.document.relations
  map.document.root.children[0].notes = ['  原文  ']
  assert.throws(()=>applyBatch(data,batch({...note,text:'原文'})),/重复/)
  const result = applyBatch(data,batch(note))
  map.document.root.children[0].notes.push(note.text)
  assert.deepEqual(result,data)
})

test('锁定和确定区保护向下继承，待审节点及不支持的原图语义保持只读',()=>{
  for (const protect of [
    (m,n)=>n.locked=true, (m,n)=>n.zone='confirmed', m=>m.pending=['item'],
    m=>m.document.extra=true
  ]) {
    const data = workspace()
    const map = data.maps[0]
    protect(map,map.document.root.children[0])
    for (const edit of [add,rename,note,bind,link,archive])
      assert.throws(()=>applyBatch(data,batch({...edit,node:'item'})),/锁定|待审/)
  }
  const data = workspace()
  data.maps[0].pending = ['draft']
  assert.throws(()=>applyBatch(data,batch({...archive,node:'item'})),/上级/)
  assert.doesNotThrow(()=>applyBatch(data,batch({...rename,node:'item'})))
  data.maps[1].document.root.locked = true
  assert.doesNotThrow(()=>applyBatch(data,batch({...link,node:'keep'})))
})

test('归档只移出整支，拒绝根节点、含锁定、待审、关联或文件绑定的分支',()=>{
  const data = workspace()
  assert.throws(()=>applyBatch(data,batch({...archive,node:'root'})),/根节点/)
  const result = applyBatch(data,batch(archive))
  assert.deepEqual(result.maps[0].document.root.children,[node('keep')])
  assert.equal(data.maps[0].document.root.children.length,2)
  const edge = {from:'home',node:'item',kind:'reference',map:'other',target:'root'}
  for (const change of [
    (d,m,n)=>n.locked=true, (d,m)=>m.pending=['item'],
    (d,m)=>m.document.relations.push({from:'draft',to:'item',why:'关联'}),
    d=>d.links.push(edge), d=>d.links.push({...edge,from:'other',node:'root',map:'home',target:'item'}),
    (d,m)=>m.bindings=[{node:'item',file:'README.md',symbol:'文档',tests:[]}]
  ]) {
    const original = workspace()
    const map = original.maps[0]
    change(original,map,map.document.root.children[0].children[0])
    assert.throws(()=>applyBatch(original,batch(archive)),/不能归档/)
  }
})

test('后续操作或最终工程校验失败时，整批不产生副作用',()=>{
  const data = workspace()
  for (const edits of [
    [note,note],[add,add],[bind,bind],[link,{...link,kind:'reference'}],
    [rename,rename],[{...rename,node:'missing'}],[{...rename,map:'missing'}],
    [archive,{...add,node:'keep',id:'item'}],[archive,{...note,node:'item'}],
    [link,archive],[bind,archive],[{...link,target:'future'},{...add,map:'docs/guide',node:'root',id:'future'}],
    [{...link,map:'docs/guide',node:'root',targetMap:'other'},{...link,map:'other',node:'root'}],
    [{...link,map:'docs/guide',node:'root',targetMap:'home'}]
  ]) {
    assert.throws(()=>applyBatch(data,batch({...rename,node:'keep'},...edits)))
    assert.deepEqual(data,workspace())
  }
})

test('待审数据无效、原图结构错误、超限的树均拒绝继续编辑',()=>{
  for (const change of [
    m=>m.pending='item',m=>m.pending=['missing'],m=>m.pending=['item','item'],
    m=>m.bindings=null,m=>m.bindings=[null],m=>m.history={},m=>m.document.relations=null,
    m=>m.document.root.children.push(node('item')),m=>m.document.root.locked=1
  ]) {
    const data = workspace()
    change(data.maps[0])
    assert.throws(()=>applyBatch(data,batch({...rename,map:'other',node:'root'})),/待审|无效|重复/)
  }
  const wide = workspace()
  wide.maps[0].document.root.children = Array.from({length:599},(_,i)=>node('n'+i))
  assert.throws(()=>applyBatch(wide,batch({...add,node:'root'})),/600/)
  const nested = Array.from({length:31},(_,i)=>({...add,node:i?'deep'+(i-1):'root',id:'deep'+i}))
  assert.throws(()=>applyBatch(workspace(),batch(...nested)),/30/)
})
