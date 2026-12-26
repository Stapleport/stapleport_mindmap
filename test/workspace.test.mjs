import { loadSeed } from '../server/core/kernel.mjs'
import { portalOutline } from '../src/mod/reading/library.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { rmSync } from 'node:fs'
import { loadWorkspace, writeWorkspace, respond, httpApi } from '../workspace.mjs'
import { sourceHints } from '../src/core/board/preconfirm.ts'
import { browserHome, isExample, localEntry, localSeeds, projectContext, projectRoots, projectName, projectLinks, packProject, mapDirectory, pack, unpack, workspaceBoards, joinFiles, splitFiles, group, edges, rollup } from '../src/core/board/workspace.ts'
import { invoke, reviewPacket } from '../src/core/board/workspace-api.ts'
import { apply } from '../src/core/board/desk-store.ts'
import { contentView, markdown, item, pending } from '../src/core/board/desk-data.ts'

const boards = workspaceBoards()
const data = pack(boards,boards[0])
const v2 = boards.find(b=>b.id==='v2')
const args = {map:'v2',node:'archive',base:0,before:item(v2,'archive').label,title:'范围',text:'整支归档包含所有后代',why:'明确范围',example:'包括孙节点',basis:'核对 park'}
const call = (op,args)=>invoke(data,op,args)
const change = (b,c,target='archive')=>apply(b,{board:b.id,base:b.revision,target,change:c,reason:'核对',token:crypto.randomUUID()})

test('V2 示例工程往返一致，展开到新目录，拒绝覆盖',async t=>{
  const expected = JSON.parse(JSON.stringify(data))
  const out = join(tmpdir(),'workspace-'+crypto.randomUUID())
  writeWorkspace(data,out)
  t.after(()=>rmSync(out,{recursive:true}))
  assert.deepEqual(await loadSeed(out),expected)
  assert.deepEqual(await loadWorkspace(out),expected)
  assert.throws(()=>writeWorkspace(data,out),/EEXIST/)
})

test('工程副本隔离，路径、树、关联和绑定往返不变',()=>{
  const a = unpack(data), b = unpack(data)
  assert.deepEqual(group([...a,...b],a[0]),a)
  const pick = x=>x.maps.map(({document,bindings})=>({document,bindings}))
  const saved = pack(a,a[0])
  assert.deepEqual(pick(saved),pick(data))
  assert.deepEqual(saved.links,data.links)
  const files = splitFiles(data)
  assert.equal(files.size,data.maps.length+2)
})

test('重复挂接只计一次，允许互相引用，拒绝循环子图和悬空目标',()=>{
  const d = structuredClone(data)
  const link = {from:'v2-guide',node:'root',kind:'child',map:'team',target:'root'}
  d.links.push(link)
  const tree = invoke(d,'map.tree')
  assert.deepEqual(tree.summary,{maps:9,nodes:213,pending:5})
  assert.equal(tree.summary.pending,rollup(boards,edges(boards),'home').pending)
  const back = {from:'team',node:'root',kind:'reference',map:'v2-guide',target:'root'}
  d.links.push(back)
  assert.equal(unpack(d).length,9)
  back.kind='child'
  assert.throws(()=>unpack(d),/循环/)
  back.target='missing'
  assert.throws(()=>unpack(d),/不存在/)
  d.links.pop()
  d.links.push(link)
  assert.throws(()=>unpack(d),/重复/)
})

test('工程目录拒绝跨目录取图与越界绑定',async()=>{
  const files = splitFiles(data)
  files.get('workspace.json').maps[0].file='../keys.map.json'
  await assert.rejects(joinFiles(f=>files.get(f)),/路径/)
  const d = structuredClone(data)
  d.maps.find(m=>m.id==='v2').bindings[0].file='../file'
  assert.throws(()=>unpack(d),/相对路径/)
})

test('从总图一层层读取，按函数查绑定，取回局部上下文',()=>{
  const home = call('map.tree')
  const guide = call('map.tree',{map:home.children[0].links[0].map})
  assert.equal(guide.children[2].links[0].map,'v2')
  assert.equal(guide.summary.maps,4)
  assert.ok(call('map.search',{q:'park'}).hits.some(x=>x.id==='archive'))
  const c = call('node.context',args)
  assert.equal(c.parents[0].from,'v2-guide')
  assert.equal(c.ancestors.at(-1).id,'decisions')
  assert.equal(c.bindings.length,1)
  assert.equal(c.bindings[0].symbol,'park')
  assert.ok(c.bindings[0].tests.length)
  assert.equal(call('node.read',args).bindings,undefined)
  assert.throws(()=>call('map.remove'),/不支持/)
})

test('提案先预览再待审，拒绝过期、重复、跨工程和已拒绝的内容',()=>{
  const preview = call('proposal.preview',args)
  assert.equal(preview.after,args.text)
  const packet = call('proposal.create',args)
  assert.throws(()=>reviewPacket(v2,{...packet,workspace:'elsewhere'}))
  assert.throws(()=>call('proposal.create',{...args,before:'旧原文'}))
  const staged = change(v2,reviewPacket(v2,packet))
  assert.equal(item(staged,'archive').label,args.before)
  assert.equal(pending(item(staged,'archive')),true)
  assert.throws(()=>reviewPacket(staged,packet),/版本/)
  assert.throws(()=>reviewPacket(staged,{...packet,base:1}),/待审/)
  const rejected = change(staged,{action:'驳回'})
  assert.throws(()=>reviewPacket(rejected,{...packet,base:2}),/驳回/)
  const accepted = change(staged,{action:'采纳',text:args.text})
  assert.equal(item(accepted,'archive').label,args.text)
  const next = pack(boards.map(b=>b===v2?accepted:b),accepted)
  assert.equal(invoke(next,'history.read',args).at(-1).action,'采纳')
})

test('审计回执只生成备注，不能改变原文和审批状态',()=>{
  const note = call('audit.submit',{...args,summary:'未验证'})
  const after = change(v2,reviewPacket(v2,note))
  const n = item(after,'archive')
  assert.match(n.notes[0],/未验证/)
  assert.equal(n.label,args.before)
  assert.equal(n.state,undefined)
})

test('MCP 协商、工具清单、按节点调用和不支持的请求',async()=>{
  const rpc = (method,params)=>respond({jsonrpc:'2.0',id:1,method,params},call)
  assert.equal((await rpc('initialize',{protocolVersion:'2025-03-26'})).result.protocolVersion,'2025-03-26')
  assert.equal((await rpc('tools/list')).result.tools.length,12)
  const reply = await rpc('tools/call',{name:'node_context',arguments:args})
  assert.deepEqual(JSON.parse(reply.result.content[0].text),call('node.context',args))
  assert.equal((await rpc('tools/call',{name:'approve'})).result.isError,true)
})

test('本地 HTTP 校验令牌，阻止网页来源，返回与 CLI 一致的结果',async t=>{
  assert.throws(()=>httpApi(call,'short'))
  const token = crypto.randomUUID()
  const server = httpApi(call,token).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const send = headers=>fetch('http://127.0.0.1:'+server.address().port+'/call',
    {method:'POST',headers,body:JSON.stringify({op:'map.tree'})})
  const authorization = 'Bearer '+token
  assert.equal((await send({})).status,403)
  assert.equal((await send({authorization,origin:'https://example.org'})).status,403)
  assert.deepEqual(await (await send({authorization})).json(),call('map.tree'))
})

test('自建工程绑定可供外部按节点读取，路径检查、撤销与归档不丢关联',()=>{
  const all=unpack(data), b=all.find(b=>b.space.key==='home')
  const add=file=>change(b,{action:'绑定文件',files:[{node:'root',file,symbol:'assemble',tests:['test/app.mjs']}]},'project')
  assert.throws(()=>add('../bad'),/相对路径/)
  const next=add('src/app.ts')
  const read=x=>invoke(pack(all.map(y=>y===b?x:y),x),'node.context',{map:'home',node:'project'}).bindings
  assert.deepEqual(read(next),[{node:'project',file:'src/app.ts',symbol:'assemble',tests:['test/app.mjs']}])
  assert.deepEqual(read(change(next,{action:'撤销'},'project')),[])
  const archived=change(next,{action:'归档'},'project')
  assert.deepEqual(read(change(archived,{action:'恢复归档',revision:archived.revision},'project')),read(next))
})

test('跨图只展示直属下一层，预览按当前工作区定位，不污染业务树',()=>{
  const copy=unpack(data), home=copy.find(x=>x.space.key==='home')
  const {book,previews}=portalOutline(home,[...boards,...copy])
  assert.equal(previews.size,8)
  const entry=book.index.get('project').children.find(n=>n.name==='总体架构与业务模块')
  assert.equal(previews.get(entry.id).board,copy.find(x=>x.space.key==='v2').id)
  assert.equal(home.items.length,3)
  assert.deepEqual(pack(copy,home).links,data.links)
})

test('切图按直属子图排，引用不重复挂接，导入副本单独切换',()=>{
  const copy=unpack(data), all=[...boards,...copy]
  const {top,detached,others,count}=mapDirectory(all,v2)
  const ids=entry=>entry.children.map(x=>x.board.id)
  assert.equal(count,9)
  assert.equal(top.board.id,'home')
  assert.deepEqual(ids(top),['v2-guide','team'])
  assert.deepEqual(ids(top.children[0]),['system/mindmap-v2','system/mindmap-v2-view','v2'])
  assert.equal(top.children[0].children[2].alias,'总体架构与业务模块')
  assert.deepEqual(ids(top.children[1]),['system/agent-system','agreement','conflict'])
  assert.deepEqual(detached,[])
  assert.deepEqual(others,[copy.find(x=>x.space.key==='home')])
  assert.ok(copy.includes(mapDirectory(all,copy[0]).top.board))
})

test('未挂接的图保留其子树，引用不会变成父子关系',()=>{
  const all=structuredClone(boards), home=all.find(x=>x.id==='home')
  delete item(home,'people').links
  const {top,detached}=mapDirectory(all,home)
  assert.equal(top.children.length,1)
  assert.deepEqual(detached.map(x=>x.board.id),['team'])
  assert.equal(detached[0].children.length,3)
})

test('总图直达原工作台和引用节点，展示名不写回业务图',()=>{
  const home=boards.find(x=>x.id==='home')
  const {book,previews}=portalOutline(home,boards)
  const key='preview/project/iteration', ref='preview/project/review'
  assert.equal(book.index.get(key).name,'总体架构与业务模块')
  assert.equal(previews.get(key).board,'v2')
  assert.equal(book.index.get(ref).name,'引用 · 改图、确认与归档')
  assert.equal(previews.get(ref).node,'decisions')
  assert.deepEqual(pack(boards,home),data)
})

test('同工程子图共用工作台，切工程和导出时排除外部引用',()=>{
  const home=boards.find(b=>b.id==='home'), team=boards.find(b=>b.id==='team')
  const guide=boards.find(b=>b.id==='v2-guide')
  assert.deepEqual(projectRoots(boards),[guide,team])
  assert.deepEqual(projectContext(boards,v2).boards,projectContext(boards,guide).boards)
  assert.equal(projectContext(boards,team).boards.length,4)
  assert.equal(projectContext(boards,boards.find(b=>b.id==='conflict')).top,team)
  assert.ok(projectLinks(projectContext(boards,guide)).some(x=>x.file==='src/app/desk.ts'))
  assert.equal(projectLinks(projectContext(boards,team)).length,0)
  const out=packProject(boards,v2)
  assert.equal(out.root,'v2-guide')
  assert.equal(unpack(out).length,4)
  assert.ok(!out.links.some(l=>l.map==='conflict'))
  assert.deepEqual(packProject(boards,home),data)
})

test('同名工程副本与同路径文件按工程隔离，预确认只预标自己的文件和测试',()=>{
  const pkg=packProject(boards,boards.find(b=>b.id==='team'))
  const a=unpack(pkg), b=unpack(pkg), all=[...boards,...a,...b]
  const roots=projectRoots(all)
  const file='contracts/mod/Rewards.sol'
  for (const [project,symbol] of [[a,'pay'],[b,'collect']]) {
    const n=project[0].items[0]
    n.files=[{node:n.id,file,symbol,tests:['test/'+symbol+'.ts']}]
  }
  const x=projectContext(all,a[1]), y=projectContext(all,b[1])
  assert.notEqual(projectName(x.top,roots),projectName(y.top,roots))
  assert.deepEqual(projectLinks(x).map(l=>l.file),[file,'test/pay.ts'])
  assert.deepEqual(projectLinks(y).map(l=>l.file),[file,'test/collect.ts'])
  assert.deepEqual(sourceHints(a[0],[a[0].items[0]]).map(h=>[h.path,h.direct]),[[file,true],['test/pay.ts',false]])
  assert.equal(sourceHints(a[0],[a[0].items[1]])[0].direct,false)
  assert.equal(packProject(all,b[0]).maps.length,4)
})

test('挂接处跟随目标图改名，保留用户自己的业务文字和搜索别名',()=>{
  const all=structuredClone(boards), home=all.find(b=>b.id==='home')
  const guide=all.find(b=>b.id==='v2-guide')
  guide.items[0].label='改名工程'
  assert.equal(portalOutline(home,all).book.index.get('project').name,'改名工程')
  assert.equal(mapDirectory(all,home).top.children[0].alias,'脑图工具 V2')
  item(home,'project').label='复核交付'
  assert.equal(portalOutline(home,all).book.index.get('project').name,'复核交付 → 改名工程')
})

test('工程名、子图挂接、根标题与导出一致，引用单独标注',()=>{
  const guide = boards.find(b=>b.id==='v2-guide')
  const {book} = portalOutline(guide,boards)
  assert.equal(guide.items[0].label,'脑图工具 V2')
  assert.deepEqual(guide.items.slice(1,4).map(n=>n.label),['产品定位与设计原则','脑图布局与交互','总体架构与业务模块'])
  for (const n of guide.items.slice(1)) {
    const link = n.links[0]
    const dest = boards.find(b=>b.id===link.map)
    assert.equal(n.label,item(dest,link.target).label)
    assert.equal(book.index.get(n.id).name,(link.kind==='reference'?'引用 · ':'')+n.label)
    assert.equal(markdown(dest).split('\n')[0],'# '+dest.items[0].label)
  }
})

test('旧内置图仅升级默认标题，保留个人改字、导入副本、日志与原图',()=>{
  for (const [id,old] of [['v2-guide','V2 工程总图'],['v2','脑图工具 V2'],['system/mindmap-v2','脑图工具 V2 主旨'],['system/mindmap-v2-view','V2 脑图视图设计']]) {
    const fresh = boards.find(b=>b.id===id)
    const b = structuredClone(fresh)
    b.items[0].label = old
    if (id!=='v2') b.question = old
    b.revision = 7
    if (id==='v2-guide') {
      item(b,'purpose').label='项目主旨'
      item(b,'design').label='我的交互草稿'
      item(b,'iteration').label='工程迭代'
      item(b,'review').label='改图与确认'
    }
    const next = contentView(b)
    assert.equal(next.items[0].label,fresh.items[0].label)
    assert.equal(next.question,fresh.question)
    assert.equal(next.revision,7)
    assert.deepEqual(next.log,b.log)
    assert.equal(next.snapshot?.original,b.snapshot?.original)
    assert.equal(contentView(next),next)
    if (id==='v2-guide') assert.deepEqual(next.items.slice(1,5).map(n=>n.label),['产品定位与设计原则','我的交互草稿','总体架构与业务模块','改图、确认与归档'])
    assert.equal(contentView({...b,id:'copy-'+id,space:{key:id,group:'copy',root:id,id:'my'}}).items[0].label,old)
    b.items[0].label='我自己的标题'
    assert.equal(contentView(b).items[0].label,'我自己的标题')
  }
})

test('按问题返回少量候选路径，分支范围与当前版本一致',()=>{
  const {hits}=call('map.locate',{map:'v2',q:'server/tunnel.mjs 里 SSH 的 -L 参数怎么拼？',limit:1})
  assert.deepEqual(hits,[{map:'v2',node:'ssh-forward',base:0,path:['总体架构与业务模块','总体架构','Web、SSH 与桌面接入','SSH 转发到远程工程，代码留在原机']}])
  const query={map:'v2',node:'service',q:'commitProject'}
  const changed=change(v2,{action:'修改',text:'持久化新标题'},'service')
  const result=invoke(pack(boards.map(b=>b===v2?changed:b),changed),'map.locate',query)
  assert.equal(result.hits[0].node,'save-project')
  assert.equal(result.hits[0].base,1)
  assert.ok(result.hits.every(h=>h.path.includes('持久化新标题')))
  assert.equal(call('map.locate',{q:'工程'}).hits.length,3)
  for (const args of [{limit:11},{limit:0},{limit:1.5},{node:'service'},{map:'unknown'},{q:' '}])
    assert.throws(()=>call('map.locate',{q:'工程',...args}))
})

test('分层检索基线按预先指定的目标节点计算首条、前三条和取材字符数',t=>{
  const questions=[
  [
    "server/tunnel.mjs 里本地和远端端口不一样时，SSH 的 -L 参数怎么拼？",
    "ssh-forward"
  ],
  [
    "architecture.mjs 在哪儿查出两个模块互相 import？",
    "layers"
  ],
  [
    "rejectionScope 为什么把我没勾的几项也算进去了？",
    "dependent"
  ],
  [
    "把浏览器拉窄后，arrangeColumns 怎么决定每列占多少空间？",
    "width"
  ],
  [
    "改了一个公共文件，怎么查哪些地方用了它、要补跑哪些测试？",
    "impact"
  ],
  [
    "想把收起来的旧分支放回去，为什么提示要先恢复上级？",
    "recover"
  ],
  [
    "给一条已有规则补个特殊情况，还要重新指定对应的代码位置吗？",
    "inherit"
  ],
  [
    "审计材料里 D2.3 这样的编号怎么生成，能找到原文起止行吗？",
    "extract"
  ]
]
  let first=0, top3=0
  const sizes=[]
  for (const [q,node] of questions) {
    const result=call('map.locate',{map:'v2',q})
    const rank=result.hits.findIndex(h=>h.node===node)
    const context=call('node.context',{map:'v2',node})
    if (rank===0) first++
    if (rank>=0) {
      top3++
      sizes.push(JSON.stringify(result).length+JSON.stringify(context).length)
    }
  }
  t.diagnostic(JSON.stringify({first,top3,total:questions.length,sizes,all:JSON.stringify(data).length}))
  assert.ok(first>=4 && top3>=6)
})

test('浏览器首次进入只有可编辑的总图，示例在另一个工程内',()=>{
  const [fresh] = localSeeds(localEntry(null,null))
  assert.equal(fresh.id,browserHome)
  assert.equal(fresh.items.length,1)
  assert.equal(fresh.items[0].label,'未命名脑图')
  assert.equal(fresh.revision,0)
  assert.equal(fresh.items.some(pending),false)
  assert.equal(localSeeds(browserHome)[0].id,fresh.id)
  const all = [fresh,...boards]
  const saved = packProject(all,fresh)
  assert.equal(saved.maps.length,1)
  assert.equal(saved.links.length,0)
  assert.equal(projectContext(all,fresh).top,fresh)
  assert.deepEqual(pack(boards,boards[0]),pack(all,boards[0]))
})

test('保留自建图和旧链接，旧版自动记住的示例不接管入口',()=>{
  for (const b of boards) {
    assert.ok(isExample(b.id))
    assert.equal(localEntry(null,b.id),browserHome)
    assert.equal(localEntry(b.id,'custom'),b.id)
    assert.deepEqual(localSeeds(b.id).map(x=>x.id),boards.map(x=>x.id))
  }
  assert.equal(localEntry(null,'custom'),'custom')
  assert.deepEqual(localSeeds('custom'),[])
})
