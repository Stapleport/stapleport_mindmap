import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {buildPages,openPages} from '../git-pages.ts'
import {github} from '../git-client.ts'

const sha = 'a'.repeat(40)
const previous = 'b'.repeat(40)
const stale = /不符/
const digest = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const node = (id,...children)=>({id,label:id,children})
const unexpected = async ()=>assert.fail('意外读取了工程包或分图')

async function fixture(extra=0) {
  const map = (id,...children)=>({id,revision:2,document:{format:'mindmap/1',root:node('root',...children),relations:[]}})
  const guide = map('docs/guide',
    node('part1',{...node('detail'),notes:['正文']}),
    ...Array.from({length:5},(_,i)=>node('part'+(i+2))),
    node('omitted'),node('review',node('pending')),node('links',node('source')))
  guide.pending = ['pending']
  guide.history = [{revision:2,focus:'detail',action:'修改',time:42}]
  guide.bindings = [{node:'detail',file:'src/guide.ts',symbol:'guide',tests:[]}]
  const home = map('home',node('start',node('leaf')))
  const other = map('other',node('chapter',node('target'),node('hidden')))
  const workspace = {format:'mindmap-workspace/1',id:'fixture',root:'home',
    maps:[guide,home,other,...Array.from({length:extra},(_,i)=>map('extra'+i))],
    links:[
      {from:'home',node:'start',kind:'child',map:'docs/guide',target:'root'},
      {from:'docs/guide',node:'source',kind:'reference',map:'other',target:'target'}
    ]}
  const {index,pages} = await buildPages(structuredClone(workspace),sha)
  const snapshot = {sha,workspace}
  const load = async slot=>pages[Number(slot)]
  return {index,pages,snapshot,load}
}

test('索引保留总图全文、其余图前六支标题、待审及跨图端点路径，摘要和数量来自原文',async ()=>{
  const {index,pages,snapshot:{workspace}} = await fixture()
  assert.deepEqual(pages,workspace.maps)
  assert.equal(index.format,'mindmap-pages/1')
  assert.equal(index.sha,sha)
  assert.equal(index.hash,digest(workspace))
  assert.deepEqual(index.entries,pages.map((m,i)=>({id:m.id,nodes:[13,3,4][i],bindings:i===0?1:0,hash:digest(m)})))
  assert.deepEqual(index.workspace.links,workspace.links)
  const [guide,home,other] = index.workspace.maps
  assert.deepEqual(home,workspace.maps[1])
  assert.deepEqual(guide.document.root,node('root',...Array.from({length:6},(_,i)=>node('part'+(i+1))),
    node('review',node('pending')),node('links',node('source'))))
  assert.deepEqual(guide.pending,['pending'])
  assert.deepEqual(guide.history,[])
  assert.deepEqual(guide.bindings,[])
  assert.deepEqual(other.document.root,node('root',node('chapter',node('target'))))
  await assert.rejects(buildPages(workspace,'main'),stale)
})

test('当前提交的索引损坏时拒绝打开，错误的提交参数和回退快照也会被拒绝',async ()=>{
  const {index,snapshot} = await fixture()
  await assert.rejects(openPages(index,'main',unexpected,unexpected),stale)
  await assert.rejects(openPages(undefined,sha,unexpected,async ()=>({...snapshot,sha:previous})),stale)
  for (const damage of [
    i=>i.entries.pop(),i=>i.entries.reverse(),i=>i.hash='bad',i=>i.entries[0].hash='bad',
    i=>i.entries[0].nodes=10,i=>i.entries[0].nodes=601,i=>i.entries[0].bindings=-1,
    i=>i.entries[1].nodes++,i=>i.entries[1].bindings++,i=>i.workspace.maps[1].revision++
  ]) {
    const copy = structuredClone(index)
    damage(copy)
    await assert.rejects(openPages(copy,sha,unexpected,unexpected),stale)
  }
})

test('并发读取合并同图请求，不同图都保留，已读图和未知图不发请求',async ()=>{
  const {index,load,pages} = await fixture()
  const slots = []
  const book = await openPages(index,sha,async slot=>{ slots.push(slot); return load(slot) },unexpected)
  assert.equal(book.bindings,true)
  assert.deepEqual([...book.missing],[['docs/guide',13],['other',4]])
  assert.match(book.progress,/1\/3/)
  await book.ensure('home')
  await assert.rejects(book.ensure('absent'),/没有这张图/)
  assert.deepEqual(slots,[])
  await Promise.all(['docs/guide','other','docs/guide'].map(book.ensure))
  await book.ensure('other')
  assert.deepEqual(slots.sort(),['000','002'])
  assert.deepEqual(book.main.data.maps,pages)
  assert.equal(book.main.boards.get('docs/guide').items.length,13)
  assert.equal(book.missing.size,0)
  assert.match(book.progress,/3\/3/)
})

test('单页错误不替换预览，重试时核对图名、摘要、节点数、绑定数和预览内容',async ()=>{
  const {index,pages,load} = await fixture()
  const attempts = [null,pages[2],{...pages[0],revision:3},pages[0]]
  const book = await openPages(index,sha,async ()=>attempts.shift(),unexpected)
  const first = book.main
  for (let i=0;i<3;i++) {
    await assert.rejects(book.ensure('docs/guide'),stale)
    assert.equal(book.main,first)
    assert.equal(book.missing.get('docs/guide'),13)
  }
  await book.ensure('docs/guide')
  assert.deepEqual(book.main.data.maps[0],pages[0])
  for (const damage of [
    i=>i.entries[0].nodes++,i=>i.entries[0].bindings++,i=>i.workspace.maps[0].document.root.label='错误预览'
  ]) {
    const copy = structuredClone(index)
    damage(copy)
    const invalid = await openPages(copy,sha,load,unexpected)
    await assert.rejects(invalid.ensure('docs/guide'),stale)
    assert.equal(invalid.missing.get('docs/guide'),copy.entries[0].nodes)
  }
})

test('恢复同一提交的批次时按图去重并加载链接两端，超过八张未读图才改取整包',async ()=>{
  const {index,load,snapshot} = await fixture(7)
  const slots = []
  let active = 0, peak = 0
  const book = await openPages(index,sha,async slot=>{
    slots.push(slot)
    peak = Math.max(peak,++active)
    const page = await load(slot)
    active--
    return page
  },unexpected)
  const rename = map=>({op:'rename',map,node:'root',text:'改名'})
  const batch = {format:'mindmap-batch/1',message:'恢复编辑',baseCommit:sha,edits:[
    {op:'link',map:'other',node:'hidden',kind:'reference',targetMap:'docs/guide',target:'detail'},
    rename('other'),rename('home'),...Array.from({length:6},(_,i)=>rename('extra'+i))
  ]}
  await book.restore({...batch,baseCommit:previous})
  assert.deepEqual(slots,[])
  await book.restore(batch)
  assert.equal(peak,4)
  assert.deepEqual(slots.sort(),['000','002','003','004','005','006','007','008'])
  assert.deepEqual([...book.missing.keys()],['extra6'])
  const expanded = await openPages(index,sha,unexpected,async ()=>snapshot)
  await expanded.restore({...batch,edits:[...batch.edits,rename('extra6')]})
  assert.equal(expanded.missing.size,0)
  assert.deepEqual(expanded.main.data,snapshot.workspace)
})

test('发送前校验只检查传入快照，成功或失败都不展开、替换或清空未读图',async ()=>{
  const {index,snapshot,load} = await fixture()
  const book = await openPages(index,sha,load,unexpected)
  await book.ensure('other')
  const before = book.main
  assert.deepEqual((await book.verify(snapshot)).data,snapshot.workspace)
  await assert.rejects(book.verify({...snapshot,sha:previous}),stale)
  await assert.rejects(book.verify({sha,workspace:index.workspace}),stale)
  assert.equal(book.main,before)
  assert.deepEqual([...book.missing],[['docs/guide',13]])
  assert.match(book.progress,/2\/3/)
  await book.ensure('docs/guide')
  assert.deepEqual(book.main.data,snapshot.workspace)
})

test('整包和发送前校验都会重建索引，比对未读图预览及条目',async ()=>{
  const {index,snapshot} = await fixture()
  for (const damage of [i=>i.entries[2].hash='0'.repeat(64),i=>i.workspace.maps[2].revision++]) {
    const copy = structuredClone(index)
    damage(copy)
    const book = await openPages(copy,sha,unexpected,async ()=>snapshot)
    const before = book.main
    await assert.rejects(book.verify(snapshot),stale)
    await assert.rejects(book.everything(),stale)
    assert.equal(book.main,before)
    assert.equal(book.missing.size,2)
  }
})

test('整包失败可重试，并发整包只取一次，迟到的单页不会覆盖已校验的整包',async ()=>{
  const {index,snapshot,pages} = await fixture()
  const page = Promise.withResolvers()
  const attempts = [{...snapshot,sha:previous},{sha,workspace:index.workspace},snapshot]
  let calls = 0
  const book = await openPages(index,sha,async ()=>page.promise,async ()=>attempts[calls++])
  const loading = book.ensure('other')
  const before = book.main
  await assert.rejects(book.everything(),stale)
  await assert.rejects(book.everything(),stale)
  assert.equal(book.main,before)
  const [a,b] = await Promise.all([book.everything(),book.everything()])
  assert.equal(a,b)
  assert.deepEqual(a.data,snapshot.workspace)
  page.resolve(pages[2])
  await loading
  assert.equal(await book.everything(),a)
  assert.equal(calls,3)
  assert.equal(book.missing.size,0)
})

const repo = 'example/maps'
const base = 'https://api.github.com/repos/'+repo
const metadata = {id:42,full_name:repo,private:true,has_issues:true}
const head = {ref:'refs/heads/main',object:{type:'commit',sha}}
const start = [base,base+'/git/ref/heads/main',base+'/contents/index.json?ref=mindmap-pages']
const full = base+'/contents/project.workspace.json?ref='+sha
const missing = ()=>new Response(null,{status:404})

function githubFixture(t,...responses) {
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,...options})
    const next = responses.shift()
    return next instanceof Response ? next : Response.json(next)
  })
  return {client:github(repo,'ghu_fixture',42),calls,urls:()=>calls.map(c=>c.url)}
}

test('GitHub 首屏只读仓库、主线和索引，按编号取图，单页 404 可重试，整包锁定原提交',async t=>{
  const {index,pages,snapshot} = await fixture()
  const {client,calls,urls} = githubFixture(t,metadata,head,index,missing(),pages[0],snapshot.workspace)
  const book = await client.open()
  assert.deepEqual(urls(),start)
  await assert.rejects(book.ensure('docs/guide'),/404/)
  await book.ensure('docs/guide')
  await book.ensure('docs/guide')
  const page = base+'/contents/maps/000.json?ref=mindmap-pages'
  assert.deepEqual(urls(),[...start,page,page])
  assert.deepEqual((await book.everything()).data,snapshot.workspace)
  assert.deepEqual(urls(),[...start,page,page,full])
  assert.ok(calls.every(c=>c.method==='GET'))
  assert.ok(calls.slice(2).every(c=>c.headers.Accept==='application/vnd.github.raw+json'))
})

test('GitHub 索引缺失、过期或版本不支持时回退到原提交，权限或解析失败直接报错',async t=>{
  const {index,snapshot} = await fixture()
  const fallback = [missing(),{...index,sha:previous},{...index,format:'mindmap-pages/0'}]
  const {client,urls} = githubFixture(t,...fallback.flatMap(i=>[metadata,head,i,snapshot.workspace]),
    metadata,head,new Response(null,{status:403}),metadata,head,new Response('{'))
  for (const _ of fallback) {
    const book = await client.open()
    assert.equal(book.missing.size,0)
    assert.equal(book.progress,'整包加载')
    assert.deepEqual((await book.verify(snapshot)).data,snapshot.workspace)
    await assert.rejects(book.verify({...snapshot,sha:previous}),stale)
    await book.ensure('docs/guide')
    assert.deepEqual((await book.everything()).data,snapshot.workspace)
  }
  await assert.rejects(client.open(),/403/)
  await assert.rejects(client.open(),/JSON/)
  assert.deepEqual(urls(),[...fallback.flatMap(()=>[...start,full]),...start,...start])
})
