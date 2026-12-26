import { narrow } from '../server/search/layers.mjs'
import { evidence } from '../server/search/evidence.mjs'
import { adaptive, describe, views } from '../server/search/adaptive.mjs'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { query, respond } from '../workspace.mjs'
import { sampleWorkspace } from '../benchmark/engine.mjs'
import { candidates } from '../src/core/board/locate.ts'
import { unpack, pack, workspaceBoards } from '../src/core/board/workspace.ts'
import { modelProfile, rank, selectProfile } from '../server/search/retrieval.mjs'

const data=JSON.parse(JSON.stringify(sampleWorkspace()))
const boards=unpack(data)
const args={map:'v2',node:'access',q:'forwardArgs',limit:1}
test('工程主机分别选择向量和重排，默认兼容原模型，不接受路径或未知模型',()=>{
  assert.deepEqual(modelProfile({}),{embedder:'small',reranker:'base'})
  for (const embedder of ['small','m3']) for (const reranker of ['base','light']) {
    assert.deepEqual(modelProfile({MINDMAP_EMBEDDER:embedder,MINDMAP_RERANKER:reranker}),{embedder,reranker})
  }
  assert.throws(()=>modelProfile({MINDMAP_EMBEDDER:'../other'}),/MINDMAP_EMBEDDER/)
  assert.throws(()=>modelProfile({MINDMAP_RERANKER:'unknown'}),/MINDMAP_RERANKER/)
})
test('公开的示例底稿仅含可重新生成的内容',()=>{
  const fresh=workspaceBoards()
  assert.deepEqual(data,JSON.parse(JSON.stringify(pack(fresh,fresh[0]))))
})
test('混合检索先限定工程分支，保留精确函数名，纯向量能按相似度排序',async()=>{
  const batch=candidates(boards,args)
  assert.ok(batch.scored.every(r=>r.hit.map===args.map && r.hit.path.includes('Web、SSH 与桌面接入')))
  const scores=batch.scored.map(r=>Number(r.hit.node==='web-host'))
  assert.equal(rank(batch,scores,'vector').hits[0].node,'web-host')
  const hybrid=rank(batch,scores,'hybrid')
  assert.deepEqual(hybrid.hits,(await query(data,'map.locate',args)).hits)
  assert.equal(hybrid.limited,true)
  assert.equal(rank(batch,scores,'hybrid').hits[0].node,'ssh-forward')
  await assert.rejects(query(data,'map.locate',{...args,mode:'other'}),/mode/)
  await assert.rejects(query(data,'map.locate',{...args,mode:'vector',node:'absent'}),/分支/)
})
test('修改祖先和备注改变向量输入，移除节点后已缓存的路径不会进候选',()=>{
  const local=structuredClone(boards)
  const map=local.find(b=>b.items.some(n=>n.id==='ssh-forward'))
  const docs=()=>candidates(local,args).scored.map(r=>r.document)
  const before=docs()
  map.items.find(n=>n.id==='access').label='新的上级'
  map.items.find(n=>n.id==='ssh-forward').notes=['新的说明']
  assert.ok(docs().every(doc=>doc.includes('新的上级')&&!before.includes(doc)))
  assert.ok(docs().some(doc=>doc.includes('新的说明')))
  map.items=map.items.filter(n=>n.id!=='ssh-forward')
  assert.ok(!docs().some(doc=>doc.includes('新的说明')))
})
test('MCP 公开自动取材，缺少模型时仅自动模式退回分层匹配',async t=>{
  const tools=await respond({id:1,jsonrpc:'2.0',method:'tools/list'})
  assert.deepEqual(tools.result.tools.find(t=>t.name==='map_locate').inputSchema.properties.mode.enum,['lexical','vector','hybrid','adaptive','auto'])
  assert.deepEqual(tools.result.tools.find(t=>t.name==='map_resolve').inputSchema.required,['q'])
  const old=process.env.MINDMAP_VECTOR_HOME
  t.after(()=>{if (old===undefined) delete process.env.MINDMAP_VECTOR_HOME; else process.env.MINDMAP_VECTOR_HOME=old})
  process.env.MINDMAP_VECTOR_HOME='/missing-model-for-tests'
  await assert.rejects(query(data,'map.locate',{...args,mode:'hybrid'}),/install.py/)
  const fuzzy={...args,q:'电脑怎么连接远程工作台'}
  const fallback=await query(data,'map.resolve',fuzzy)
  assert.equal(fallback.route,'lexical')
  assert.equal(fallback.fallback,'model-unavailable')
  assert.deepEqual(fallback.hits,(await query(data,'map.locate',fuzzy)).hits)
  const empty=await query(data,'map.resolve',{...fuzzy,q:'qxxzznnnn'})
  assert.equal(empty.hits.length,0)
  assert.equal(empty.evidence,null)
  await assert.rejects(query(data,'map.resolve',{...args,limit:20}),/limit/)
  await assert.rejects(query(data,'map.resolve',{...args,node:'absent'}),/分支/)
  assert.deepEqual(await query(data,'map.locate',{...args,mode:'lexical'}),await query(data,'map.locate',args))
})

test('一次取回首选实现与测试，限制范围、标明截断，不展开外部分支',async()=>{
  const res=await respond({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'map_resolve',arguments:args}},
    (name,p)=>query(data,name,p))
  const result=JSON.parse(res.result.content[0].text)
  assert.equal(result.route,'exact')
  assert.equal(result.hits[0].node,'ssh-forward')
  assert.equal(result.hits[0].base,0)
  assert.deepEqual(result.evidence.bindings,[{node:'ssh-forward',file:'server/tunnel.mjs',symbol:'forwardArgs',tests:['test/server.test.mjs','test/ssh.test.mjs']}])
  assert.equal(result.evidence.related,undefined)
  assert.equal(result.evidence.truncated,false)
  const root=await query(data,'map.resolve',{map:'v2',q:'root'})
  assert.equal(root.evidence.truncated,true)
  assert.equal(root.evidence.bindings.length,2)
  const path=await query(data,'map.locate',{...args,mode:'auto'})
  assert.equal(path.evidence,undefined)
  assert.deepEqual(path.hits,result.hits)
  const partial=candidates(boards,{...args,q:'restartForwardArgs'})
  assert.ok(partial.scored.every(r=>r.exact<300))
})

test('自动模式在双路首选一致且领先时省去重排，接近或涉及影响则复核',async()=>{
  const rows=[0,1,2,3,4,5,6,7,8].map(i=>({hit:{path:['项'+i]},text:'',code:[],links:new Map()}))
  const scored=rows.map(({hit},i)=>({hit,score:i===0?10:2,exact:0}))
  const batch={limit:3,q:'如何查',scored}
  const model=async ({docs,pairs})=>docs?{scores:[docs.map((_,i)=>i===0?.9:.8)]}:{probabilities:pairs.map(()=>.5)}
  const run=async()=> (await adaptive(batch,rows,model,true)).stats
  assert.equal((await run()).route,'agreement')
  scored[1].score=11
  assert.equal((await run()).reranked,3)
  scored[1].score=2
  batch.q='有哪些上下游影响'
  assert.equal((await run()).reranked,7)
})

test('精确函数名绕过模型，多个向量和关联仍受分支约束',async()=>{
  const result=await query(data,'map.locate',{...args,mode:'adaptive'})
  assert.deepEqual(result.hits.map(h=>h.node),['ssh-forward'])
  const scoped=candidates(boards,args)
  const rows=describe(boards,scoped.scored)
  const vectors=views(rows)
  assert.ok(vectors.some(docs=>docs.some(s=>s.includes('forwardArgs'))&&docs.length>=3))
  for (const row of rows) for (const i of row.links.keys())
    assert.ok(rows[i].hit.path.includes('Web、SSH 与桌面接入'))
  const toy=[{id:'example',revision:0,items:[{id:'a',label:'范围内'},{id:'b',label:'范围外'}],relations:[{from:'a',to:'b'}]}]
  const only=candidates(toy,{q:'范围',map:'example',node:'a'})
  assert.deepEqual(views(describe(toy,only.scored)),[['范围内']])
})

test('补入一跳关联参与重排，禁止传递扩展，缺重排模型也可用',async()=>{
  const items=Array.from({length:11},(_,i)=>({id:String(i),label:'项目'+i}))
  const board={id:'demo',items,revision:0,relations:[{from:'0',to:'9'},{from:'9',to:'10'}]}
  const batch=candidates([board],{q:'波及哪里',limit:3})
  const rows=describe([board],batch.scored)
  let rerank=true
  const infer=async input=>{
    if (input.docs) return {scores:[input.docs.map(s=>.9-Number(s.match(/\d+/)[0])*.01)]}
    const {pairs}=input
    assert.ok(pairs.some(([,s])=>s==='项目9'))
    assert.ok(!pairs.some(([,s])=>s==='项目10'))
    return {probabilities:rerank?pairs.map(([,s])=>Number(s==='项目9')):null}
  }
  const {result,stats}=await adaptive(batch,rows,infer)
  assert.equal(stats.route,'relations')
  assert.equal(stats.expanded,1)
  assert.equal(stats.reranked,8)
  assert.equal(result.hits.length,3)
  assert.ok(result.hits.some(h=>h.node==='9'))
  rerank=false
  assert.equal((await adaptive(batch,rows,infer)).stats.reranked,0)
})

test('语料只读取明确指定目录里的普通 Markdown，排除隐藏、敏感、越界和链接目标',async t=>{
  const {loadCorpus}=await import('../benchmark/sp-corpus.mjs')
  const dir=mkdtempSync(join(tmpdir(),'book-fair-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const root=join(dir,'guide')
  mkdirSync(root)
  assert.throws(()=>loadCorpus(),/目录/)
  assert.throws(()=>loadCorpus(root),/Markdown/)
  for (const name of ['.draft','private','node_modules','dist','booths']) {
    mkdirSync(join(root,name))
    writeFileSync(join(root,name,'entry.markdown'),'# 展位')
  }
  for (const file of ['.notes.md','secret.md','credentials.md','photos.txt','../outside.md'])
    writeFileSync(join(root,file),'不应收录')
  symlinkSync(join(dir,'outside.md'),join(root,'alias.md'),'file')
  symlinkSync(join(root,'booths'),join(root,'copy'),'dir')
  writeFileSync(join(root,'guide.md'),'# 书展\n[展位](booths/entry.markdown)\n[其他](../outside.md)\n[草稿](private/entry.markdown)')
  const {rows}=loadCorpus(root)
  assert.deepEqual(rows.map(row=>row.id).sort(),['booths/entry.markdown','guide.md'])
  assert.deepEqual(rows.find(row=>row.id==='guide.md').links,['booths/entry.markdown'])
})

test('正文按段匹配，优先在同一小节出现的术语，索引不继承其他问题',async()=>{
  const {indexPassages}=await import('../benchmark/sp-corpus.mjs')
  const search=indexPassages([
    {title:'指南',paragraphs:['## 组网','转发','## UI','窗口']},
    {title:'指南',paragraphs:['## 本机','转发窗口']}
  ])
  const [a,b]=search('转发窗口')
  assert.ok(b.score>a.score)
  assert.match(b.passage,/本机/)
  assert.deepEqual(search('xyz').map(x=>x.score),[0,0])
})

test('手册自动检索返回有限的原文，直接命中跳过模型，联动问题重排或回退',async()=>{
  const {indexAuto}=await import('../benchmark/sp-corpus.mjs')
  const rows=[
    {id:'guide/port.md',path:['指南'],title:'转发',paragraphs:['## 组网','本机端口转发'+'。'.repeat(150)]},
    {id:'guide/view.md',path:['指南'],title:'窗口',paragraphs:['## 视图','另一个窗口的设置']}
  ]
  const search=indexAuto({rows,pages:new Map()})
  let calls=0
  const rerank=async()=>{calls++;return {stats:{reranked:1},result:{hits:[{node:rows[0].id}]}}}
  const {result}=await search('port.md',rerank)
  assert.equal(calls,0)
  assert.equal(result.route,'exact')
  assert.equal(result.hits[0].node,'guide/port.md')
  const linked=await search('本机端口转发影响哪些窗口',rerank)
  assert.equal(calls,1)
  assert.equal(linked.result.route,'adaptive')
  const snippet=linked.result.hits.find(h=>h.node==='guide/port.md').snippet
  assert.ok(snippet.includes('本机端口转发') && [...snippet].length<=96)
  const fallback=await search('本机端口转发影响哪些窗口',async()=>{throw Error('不可用')})
  assert.equal(fallback.result.route,'fallback')
  assert.ok(fallback.result.hits.length)
})

function fixture() {
  const rows=[]
  for (const project of ['blue','green']) for (const map of ['guide','design','ops']) {
    for (const branch of ['甲','乙','丙','丁']) for (let i=0;i<5;i++) {
      const path=[map,branch]
      if (i) path.push('条目'+i)
      const hit={map,path,node:branch+i}
      rows.push({project,hit,links:new Map(),code:[],text:''})
    }
  }
  const scored=rows.map(({hit})=>({hit,score:0,exact:0}))
  return {rows,batch:{scored,limit:3,q:'怎么查找条目'}}
}

test('按工程、图、模块逐层保留同支上下文，不混合同名分支',()=>{
  const {rows,batch}=fixture()
  batch.scored[26].score=15
  batch.scored[27].score=8
  const result=narrow(batch,rows)
  assert.deepEqual(result.scope,{before:120,after:5,projects:1,maps:1,branches:1})
  assert.deepEqual(result.batch,{...batch,scored:batch.scored.slice(25,30)})
  assert.deepEqual(result.rows.map(r=>r.hit),rows.slice(25,30).map(r=>r.hit))
  assert.ok(result.rows.every(r=>r.project==='blue' && r.hit.map==='design'))
})

test('保留跨分支高分和精确命中，按原顺序映射一跳边，邻接向量不随其他候选改变',()=>{
  const {rows,batch}=fixture()
  batch.scored.forEach((entry,i)=>{entry.score=1/(i+1)})
  batch.scored[26].score=500
  batch.scored[27].score=450
  batch.scored[109].score=410
  batch.scored[80].exact=300
  rows[26].links.set(62,1).set(25,.45)
  rows[62].links.set(26,1).set(73,.7)
  rows[80].links.set(92,1)
  const before=structuredClone({rows,batch})
  const result=narrow(batch,rows)
  const indices=result.batch.scored.map(row=>batch.scored.indexOf(row))
  assert.deepEqual(indices,indices.toSorted((a,b)=>a-b))
  assert.ok([26,27,109,80,62,92].every(i=>indices.includes(i)))
  assert.ok(!indices.includes(73))
  const at=i=>result.rows[indices.indexOf(i)]
  assert.deepEqual(at(26).links,new Map([[indices.indexOf(62),1],[indices.indexOf(25),.45]]))
  assert.deepEqual(at(62).links,new Map([[indices.indexOf(26),1]]))
  assert.deepEqual(at(62).adjacent,[rows[26],rows[73]].map(r=>r.hit.path.at(-1)))
  assert.deepEqual(result.rows.map(row=>row.hit),result.batch.scored.map(row=>row.hit))
  assert.deepEqual({rows,batch},before)
  assert.deepEqual(narrow(batch,rows),result)
})

test('无匹配、单字弱匹配、全局并列和小范围保留全部候选',()=>{
  const {rows,batch}=fixture()
  for (const [first,other] of [[0,0],[1,0],[8,8]]) {
    batch.scored.forEach((r,i)=>{r.score=i?other:first})
    const result=narrow(batch,rows)
    assert.equal(result.scope.before,result.scope.after)
    assert.deepEqual(result.rows,rows)
    assert.deepEqual(result.batch,batch)
  }
  const small={...batch,scored:batch.scored.slice(0,10)}
  small.scored[0].score=100
  assert.equal(narrow(small,rows.slice(0,10)).scope.after,10)
  assert.equal(narrow({...batch,scored:[]},[]).scope.after,0)
})

test('无图编号的手册按文件目录聚合，兼容归一化分数与相同标题',()=>{
  const rows=Array.from({length:40},(_,i)=>({
    hit:{node:'docs/'+Math.floor(i/5)+'/'+i+'.md',path:['指南','正文']},
    text:'内容',code:[],links:new Map(),passage:'正文片段'+i
  }))
  const scored=rows.map(({hit},i)=>({hit,score:i===18?.86:0,exact:0}))
  const result=narrow({scored,limit:3,q:'指南'},rows)
  assert.deepEqual(result.rows.map(row=>row.passage),rows.slice(15,20).map(row=>row.passage))
  assert.equal(result.scope.branches,1)
})

test('用户指定的分支先于自动筛选，范围外关联不能进入邻居或向量',()=>{
  const items=[{id:'root',label:'项目'},{id:'inside',label:'范围内',parent:'root'},
    {id:'outside',label:'外部转发规则',parent:'root'}]
  for (let i=0;i<5;i++) {
    items.push({id:'m'+i,label:'模块'+i,parent:'inside'})
    for (let j=0;j<4;j++) {
      items.push({id:i+'-'+j,label:i===3 && j===2?'转发规则':'条目'+j,parent:'m'+i})
    }
  }
  const boards=[{id:'demo',items,revision:0,relations:[{from:'3-2',to:'outside'}]}]
  const batch=candidates(boards,{q:'转发规则影响哪里',map:'demo',node:'inside'})
  const rows=describe(boards,batch.scored)
  const result=narrow(batch,rows)
  assert.ok(result.scope.after<result.scope.before)
  assert.ok(result.rows.every(r=>r.hit.path.includes('范围内')))
  assert.ok(result.rows.some(r=>r.hit.node==='3-2'))
  assert.ok(!views(result.rows).flat().some(doc=>doc.includes('外部')))
  const original=views(rows)
  assert.deepEqual(views(result.rows),result.batch.scored.map(row=>original[batch.scored.indexOf(row)]))
})

const node=(id,label,children=[],notes=[])=>({id,label,children,notes})
const binding=(node,symbol,file=symbol+'.js')=>({node,file,symbol,tests:[symbol+'.test.js']})

function workspace() {
  return {format:'mindmap-workspace/1',id:'example',root:'policy',
    links:[{from:'policy',node:'rule',map:'guide',target:'rule',kind:'reference'}],
    maps:[
      {id:'policy',revision:5,document:{format:'mindmap/1',
        root:node('root','发布',[
          node('rule','审批',[node('extra','例外 · 紧急恢复',[],['需要事后补审'])],['先确认范围']),
          node('review','复核',[],['先确认范围','两人签字']),
          node('archive','二跳资料',[],['不应出现'])
        ]),
        relations:[{from:'review',to:'rule',why:'复核后才能通过'},{from:'review',to:'archive',why:'二跳'}]},
        bindings:[binding('rule','approve'),binding('extra','emergency'),binding('review','review')]},
      {id:'guide',revision:12,document:{format:'mindmap/1',root:node('rule','发布手册',[],['小批量发布'])},
        bindings:[binding('rule','release')]}
    ]}
}

function search(data,q,mode,scope={},map='policy',node='rule') {
  const boards=unpack(data)
  const batch=candidates(boards,{q,...scope})
  const hit=batch.scored.find(r=>r.hit.map===map && r.hit.node===node)?.hit
  return evidence(boards,{...batch,maps:data.maps},hit,mode)
}

test('off 沿用原摘要，明确查一个符号时 auto 不额外取材，related 显式补充',()=>{
  const data=workspace()
  const original={truncated:false,notes:['先确认范围'],bindings:data.maps[0].bindings.slice(0,2),
    children:[{node:'extra',label:'例外 · 紧急恢复'}],
    related:[{map:'policy',node:'review',why:'复核后才能通过'},{map:'guide',node:'rule',kind:'reference'}]}
  assert.deepEqual(search(data,'上下游影响','off'),original)
  assert.deepEqual(search(data,'approve'),original)
  assert.deepEqual(search(data,'approve.test.js'),original)
  assert.ok(search(data,'approve','related').prefetched.length)
  assert.equal(search(data,'查不到',undefined,{map:'guide'}),null)
  assert.throws(()=>search(data,'审批','always'),/prefetch/)
})

test('影响问题按图与节点区分同名来源，双向取一跳，不重复摘要中的备注和实现',()=>{
  const data=workspace()
  const result=search(data,'审批影响哪些环节')
  const entries=result.prefetched
  assert.deepEqual(entries.find(e=>e.map==='guide'),{map:'guide',node:'rule',base:12,via:'reference',
    label:'发布手册',notes:['小批量发布'],bindings:[{file:'release.js',symbol:'release',tests:['release.test.js']}]})
  assert.deepEqual(entries.find(e=>e.node==='review').notes,['两人签字'])
  assert.deepEqual(entries.find(e=>e.node==='extra'),{map:'policy',node:'extra',base:5,via:'child',notes:['需要事后补审']})
  assert.doesNotMatch(JSON.stringify(entries),/二跳|不应出现|先确认范围|approve|emergency/)
  const reverse=search(data,'关联',undefined,{},'guide').prefetched
  assert.deepEqual(reverse.map(e=>[e.map,e.node,e.base]),[['policy','rule',5]])
})

test('map、node 同时裁剪跨图、同图关联、父级、共享文件和记录',()=>{
  const data=workspace()
  data.maps[0].bindings.push(binding('archive','forbidden','approve.js'))
  data.maps[0].history=[{focus:'archive',revision:3,action:'forbidden'}]
  const scoped=search(data,'影响、例外和历史','related',{map:'policy',node:'rule'})
  assert.equal(scoped.related,undefined)
  assert.deepEqual(scoped.prefetched.map(e=>e.node),['extra'])
  assert.doesNotMatch(JSON.stringify(scoped),/forbidden|复核|发布手册|小批量发布/)
  const leaf=search(data,'依赖','related',{map:'policy',node:'extra'},'policy','extra')
  assert.equal(leaf.prefetched,undefined)
  const map=search(data,'哪些实现要测试',undefined,{map:'policy'})
  assert.ok(map.prefetched.some(e=>e.via==='shared-file' && e.node==='archive'))
  assert.doesNotMatch(JSON.stringify(map),/release|发布手册/)
})

test('按问题挑选例外或实现，分支例外可追到允许范围内父级的实现与测试',()=>{
  const data=workspace()
  assert.deepEqual(search(data,'审批有什么例外').prefetched.map(e=>e.node),['extra'])
  const implementation=search(data,'which tests to run?').prefetched
  assert.deepEqual(implementation.map(e=>e.bindings[0].symbol).sort(),['release','review'])
  const parent=search(data,'审批代码实现',undefined,{map:'policy'},'policy','extra').prefetched
  assert.equal(parent[0].via,'parent')
  assert.deepEqual(parent[0].bindings[0].tests,['approve.test.js'])
})

test('测试超过主摘要数量时只补未列出的测试，预取不修改原快照',()=>{
  const data=workspace()
  const binding=data.maps[0].bindings[0]
  binding.tests.push('second.js','third.js')
  const before=structuredClone(data)
  const result=search(data,'还要执行哪些测试',undefined,{map:'policy',node:'rule'})
  assert.deepEqual(result.bindings[0].tests,['approve.test.js','second.js'])
  assert.deepEqual(result.prefetched[0].bindings,[{file:'approve.js',symbol:'approve',tests:['third.js']}])
  assert.deepEqual(data,before)
})

test('历史只返回对应图版本内当前节点的动作摘要，排除未来、异图和任意附加字段',()=>{
  const data=workspace()
  data.maps[0].history=[
    {focus:'rule',revision:1,action:'提案'},
    {focus:'rule',revision:2,action:'暂缓',time:200},
    {focus:'rule',revision:4,action:'采纳',time:400,reason:'隐藏理由',before:['旧原文']},
    {focus:'archive',revision:5,action:'不相关'},
    {focus:'rule',revision:6,action:'未来'},
    {focus:'rule',revision:5,action:{text:'异常'}}
  ]
  data.maps[1].history=[{focus:'rule',revision:2,action:'异图记录'}]
  const result=search(data,'之前的决定',undefined,{map:'policy'})
  assert.deepEqual(result.prefetched,[{map:'policy',node:'rule',via:'hit',base:5,
    history:[{revision:4,action:'采纳',time:400},{revision:2,action:'暂缓',time:200}]}])
  assert.equal(result.truncated,true)
  const boards=unpack(data)
  const batch=candidates(boards,{q:'历史',map:'policy'})
  const hit=batch.scored.find(r=>r.hit.node==='rule').hit
  data.maps[0].revision++
  assert.equal(evidence(boards,{...batch,maps:data.maps},hit).prefetched,undefined)
  assert.equal(evidence(boards,batch,{...hit,base:9}),null)
})

test('map.resolve 精确定位也可显式预取同版记录，切换策略不改变候选',async()=>{
  const data=workspace()
  data.maps[0].history=[{focus:'rule',revision:4,action:'驳回',time:400}]
  const resolve=prefetch=>query(data,'map.resolve',{q:'审批',prefetch})
  const off=await resolve('off')
  const related=await resolve('related')
  assert.equal(related.route,'exact')
  assert.deepEqual(related.hits,off.hits)
  assert.equal(off.evidence.prefetched,undefined)
  assert.deepEqual(related.evidence.prefetched.find(e=>e.via==='hit'),{
    map:'policy',node:'rule',base:5,via:'hit',history:[{revision:4,action:'驳回',time:400}]
  })
  await assert.rejects(resolve('unknown'),/prefetch/)
})

test('预取总量有上限，保留完整字符，裁剪时不截断文件名',()=>{
  const data=workspace()
  const rule=data.maps[0].document.root.children[0]
  rule.children=Array.from({length:7},(_,i)=>node(i?'other'+i:'extra','例外 · '+i,[],['🔎'.repeat(300)]))
  const output=search(data,'例外',undefined,{map:'policy',node:'rule'})
  assert.equal(output.truncated,true)
  assert.equal(output.prefetched.length,3)
  assert.ok(JSON.stringify(output.prefetched).length<=1200)
  assert.ok(output.prefetched.every(e=>e.notes[0]==='🔎'.repeat(140)))
  data.maps[1].bindings[0].file='x'.repeat(500)
  data.maps[1].bindings[0].tests=['a'.repeat(500),'b'.repeat(500)]
  const limited=search(data,'实现与测试')
  assert.ok(JSON.stringify(limited.prefetched).length<=1200)
  assert.equal(limited.truncated,true)
  const saved=limited.prefetched.find(e=>e.map==='guide').bindings[0]
  assert.equal(saved.file,'x'.repeat(500))
  assert.ok(saved.tests.every(t=>data.maps[1].bindings[0].tests.includes(t)))
})

test('自动选择只用本机安装的组合，显式配置覆盖问题类型',()=>{
  const pick=(q,runner=1,has=()=>true,env={})=>selectProfile({q,scored:[{score:runner},{score:10}]},env,has)
  assert.deepEqual(pick('查找入口'),{embedder:'small',reranker:'base',reason:'clear'})
  assert.deepEqual(pick('选择入口',8),{embedder:'m3',reranker:'light',reason:'ambiguous'})
  assert.deepEqual(pick('改动影响'),{embedder:'m3',reranker:'light',reason:'impact'})
  assert.deepEqual(pick('改动影响',1,k=>k!== 'm3'),{embedder:'small',reranker:'light',reason:'impact'})
  assert.deepEqual(pick('改动影响',1,k=>!['m3','light'].includes(k)),{embedder:'small',reranker:'base',reason:'impact'})
  assert.deepEqual(pick('简单问题',1,k=>['m3','light'].includes(k)),{embedder:'m3',reranker:'light',reason:'clear'})
  assert.deepEqual(pick('改动影响',1,undefined,{MINDMAP_EMBEDDER:'m3'}),{embedder:'m3',reranker:'base',reason:'pinned'})
  assert.deepEqual(pick('改动影响',1,undefined,{MINDMAP_RERANKER:'light'}),{embedder:'small',reranker:'light',reason:'pinned'})
})
test('MCP 公开预取与路由解释，默认省略诊断，精确查找无需模型',async()=>{
  const tools=await respond({id:1,jsonrpc:'2.0',method:'tools/list'})
  const schema=tools.result.tools.find(t=>t.name==='map_resolve').inputSchema.properties
  assert.deepEqual(schema.prefetch.enum,['auto','off','related'])
  assert.equal(schema.explain.type,'boolean')
  const result=await query(data,'map.resolve',{...args,explain:true,prefetch:'off'})
  assert.equal(result.route,'exact')
  assert.equal(result.trace.scope.before,candidates(boards,args).scored.length)
  assert.equal(result.trace.embedder,undefined)
  assert.equal(result.evidence.prefetched,undefined)
  assert.equal((await query(data,'map.resolve',args)).trace,undefined)
  await assert.rejects(query(data,'map.resolve',{...args,explain:'false'}),/explain/)
})

test('不同工程的同名相对路径不自动连边或预取',()=>{
  const data=workspace()
  data.links=[]
  data.maps[1].bindings=[binding('rule','release','approve.js')]
  const boards=unpack(data)
  const check=same=>{
    const batch=candidates(boards,{q:'影响'})
    const rows=describe(boards,batch.scored)
    const current=rows.find(r=>r.hit.map==='policy' && r.hit.node==='rule')
    const other=rows.findIndex(r=>r.hit.map==='guide')
    assert.equal(current.links.has(other),same)
    const extra=evidence(boards,batch,current.hit,'related').prefetched
    assert.equal(extra.some(e=>e.map==='guide' && e.via==='shared-file'),same)
  }
  check(true)
  boards[1].space={...boards[1].space,id:'another'}
  check(false)
})

test('手册影响查询仅补入前三条以外有匹配正文的直接链接，至多两条',async()=>{
  const {indexAuto}=await import('../benchmark/sp-corpus.mjs')
  const rows=Array.from({length:8},(_,i)=>({id:'d/'+i+'.md',title:'手册'+i,path:['文档'],
    paragraphs:[i===3?'无关内容':'窗口转发规则'+i+'。'.repeat(120)],links:[]}))
  rows[0].links=[1,3,5,6,7].map(i=>rows[i].id)
  const search=indexAuto({rows,pages:new Map()},()=>rows.map((r,i)=>({score:100-i})))
  const rerank=async()=>({stats:{reranked:1},result:{hits:[{node:rows[0].id}]}})
  const {result}=await search('窗口转发影响哪些规则',rerank)
  assert.deepEqual(result.evidence.prefetched.map(e=>e.node),['d/5.md','d/6.md'])
  assert.ok(result.evidence.prefetched.every(e=>e.snippet.length<=96))
  assert.equal((await search('窗口转发规则',rerank)).result.evidence,undefined)
})
