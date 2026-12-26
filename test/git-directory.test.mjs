import {test} from 'node:test'
import assert from 'node:assert/strict'
import {catalogView,mapGroups} from '../git-directory.ts'
import {project,requestFor} from '../git-review.ts'
import {readerMap,portalOutline} from '../src/mod/reading/library.ts'

function example(keys) {
  const map = (id,label,children=[])=>({
    id,revision:0,document:{format:'mindmap/1',root:{id:'r',label,children},relations:[]}
  })
  const links = keys.map((map,i)=>({from:'home',node:'n'+i,target:'r',kind:'child',map}))
  const entries = links.map(({node})=>({id:node,label:'Field guide',children:[]}))
  const workspace = {id:'example',format:'mindmap-workspace/1',root:'home',links,
    maps:[map('home','All guides',entries),...keys.map(key=>map(key,'Field guide'))]}
  const snapshot = project({sha:'2'.repeat(40),workspace})
  return {...snapshot,board:snapshot.boards.get('home')}
}

test('图集和目录按稳定路径分组，目录只存在于阅读视图，重名不丢图',()=>{
  const {board,boards,data,sha} = example(['a/may','b/may','a/june','a/b/may','other'])
  const before = structuredClone({board,data})
  const {folders,display} = catalogView(board)
  const {groups,labels} = mapGroups(boards,data.root)
  assert.deepEqual([...groups.keys()],['a','b','a/b',''])
  assert.deepEqual([...folders.values()].map(g=>g.name),['a','b','a/b','未分类'])
  assert.deepEqual([...folders.values()][0].entries.map(n=>n.id),['n0','n2'])
  assert.equal(new Set(labels.values()).size,boards.size)
  const book = readerMap(display)
  assert.equal(book.entries.length,board.items.length+4)
  assert.equal(book.index.get('n1').parent.name,'b')
  assert.notEqual(book.index.get('n0').name,book.index.get('n1').name)
  assert.deepEqual(requestFor(sha,board,'n2','check'),{
    format:'mindmap-request/1',map:'home',node:'n2',baseCommit:sha,message:'check'
  })
  for (const id of folders.keys()) assert.throws(()=>requestFor(sha,board,id,'check'),/节点/)
  assert.deepEqual({board,data},before)
})

test('无目录前缀时直接展示子图，无目录层',()=>{
  const {board} = example(['sea','shore'])
  const {folders,display} = catalogView(board)
  assert.equal(folders.size,0)
  assert.deepEqual(display.items.map(n=>n.parent),[undefined,'r','r'])
})

test('完整图集新增普通节点或备注分支时保留分类，额外分支保持真实父子关系',()=>{
  const {board,boards} = example(['a/north','b/south'])
  board.items.push({id:'task',label:'Task',parent:'r'},{id:'extra',label:'Extra',parent:'n0'})
  board.items[1].links.push({map:'b/south',target:'r',kind:'reference'})
  const {display,folders} = catalogView(board,boards)
  const book = readerMap(display)
  assert.equal(folders.size,2)
  assert.equal(book.index.get('n0').parent.name,'a')
  assert.equal(book.index.get('extra').parent.id,'n0')
  assert.equal(book.index.get('task').parent.id,'r')
  assert.equal(book.entries.length,board.items.length+2)
  boards.set('c/extra',{})
  assert.equal(catalogView(board,boards),undefined)
})

test('保留自建层级、引用、无链接和多目标节点的原结构',()=>{
  for (const change of [
    n=>n.parent='n0', n=>n.links[0].kind='reference', n=>delete n.links,
    n=>n.links.push({map:'b/south',target:'r',kind:'child'})
  ]) {
    const {board} = example(['a/north','a/south','b/south'])
    change(board.items[2])
    assert.equal(catalogView(board),undefined)
  }
  assert.equal(catalogView(example([]).board),undefined)
})

test('一张分图的全部节点即使都链接子图，也保留动态焦点和子图预览',()=>{
  const {data,sha} = example(['guide/a','guide/b','guide/c','guide/d','guide/e'])
  for (const map of data.maps.slice(1)) {
    map.document.root.label = map.id
    map.document.root.children.push({id:'start',label:'First step',children:[]})
  }
  const flat = project({sha,workspace:data})
  assert.equal(catalogView(flat.boards.get('home'),flat.boards),undefined)
  data.root = 'project'
  data.maps.unshift({id:'project',revision:0,document:{format:'mindmap/1',root:{id:'r',label:'Project',children:[]},relations:[]}})
  data.links.push({from:'project',node:'r',target:'r',kind:'child',map:'home'})
  const {boards} = project({sha,workspace:data})
  const hub = boards.get('home')
  assert.equal(catalogView(hub,boards),undefined)
  const {book,previews} = portalOutline(hub,[...boards.values()])
  assert.equal(previews.size,5)
  assert.equal(book.index.get('n0').parent.id,'r')
  assert.equal(book.index.get('n0').children[0].name,'First step')
  assert.equal(previews.get('preview/n0/start').board,boards.get('guide/a').id)
  data.maps[2].id = data.links[0].map = 'other/a'
  const nested = project({sha,workspace:data})
  assert.equal(catalogView(nested.boards.get('home'),nested.boards),undefined)
})
