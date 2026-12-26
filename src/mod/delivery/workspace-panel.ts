import { remote, source, ssh } from '../../core/board/remote.ts'
import { item, outline, pending, root, uuid, type Board, type Item, type Portal } from '../../core/board/desk-data.ts'
import { addGroup, commit, list } from '../../core/board/desk-store.ts'
import { bindings, descendants, edges, group, homeOf, joinFiles, keyOf, packProject, projectContext, projectName, projectRoots, rollup, splitFiles, unpack, type Workspace } from '../../core/board/workspace.ts'
import { reviewPacket } from '../../core/board/workspace-api.ts'
import { action, caption, field, hint, part, row, text, type Controls } from '../../shared/ui/controls.ts'
import { download, fail, notice, open } from '../../shared/ui/dialog.ts'
import { el } from '../../shared/ui/ui.ts'
import { visit } from '../../shared/ui/navigation.ts'

declare const __WORKSPACE_KIT__: Record<string,string>
const picker = (window as Window & {showDirectoryPicker?:(options:{mode:string})=>Promise<FileSystemDirectoryHandle>}).showDirectoryPicker
const go = (b:Board,node=root(b).id)=>visit(b.id,node)
const find = (all:Board[],key:string)=>all.find(b=>keyOf(b)===key)!
const home = (all:Board[],b:Board)=>find(all,homeOf(b))
function guarded(fn:()=>Promise<void>) {
  return async ()=>{ try { await fn() } catch (e) { if (!(e instanceof DOMException && e.name==='AbortError')) fail(e) } }
}
async function directory(data?:Workspace) {
  const dir = await picker!.call(window,{mode:data?'readwrite':'read'})
  if (data) {
    const existing = await (dir as FileSystemDirectoryHandle & {keys():AsyncIterableIterator<string>}).keys().next()
    if (!existing.done) throw Error('请选择空目录，已有工程不会被覆盖')
  }
  async function handle(file:string) {
    const options = {create:!!data}
    const target = file.startsWith('maps/') ? await dir.getDirectoryHandle('maps',options) : dir
    return target.getFileHandle(file.split('/').at(-1)!,options)
  }
  if (!data) {
    let remaining = 16*1024*1024
    return importSpace(await joinFiles(async name=>{
      const file = await (await handle(name)).getFile()
      if ((remaining-=file.size)<0) throw Error('工程超过 16 MB')
      return JSON.parse(await file.text())
    }))
  }
  for (const [name,value] of splitFiles(data)) {
    const stream = await (await handle(name)).createWritable()
    await stream.write(JSON.stringify(value,null,2)+'\n')
    await stream.close()
  }
  notice('已另存至 '+dir.name)
}
function importSpace(data:Workspace) {
  const all = unpack(data), b = find(all,data.root)
  open('打开工程副本',text(root(b).label+' · '+all.length+' 张图 · '+data.links.length+' 条跨图关联'),
    hint('导入当前树、备注、关联、代码绑定和版本。历史摘要和待审计数只供外部查阅，原工作区保留完整记录。'),
    action('在本机打开副本',guarded(async()=>{await addGroup(all);go(b)}),'primary'))
}
function choose(onRead:(data:any)=>void) {
  const input = document.createElement('input')
  input.type='file'
  input.accept='.json'
  input.onchange=guarded(async()=>{
    const f = input.files?.[0]
    if (!f) return
    if (f.size>16*1024*1024) throw Error('文件超过 16 MB')
    onRead(JSON.parse(await f.text()))
  })
  input.click()
}
function receive(all:Board[],packet:Record<string,unknown>) {
  const b = all.find(x=>keyOf(x)===packet.map)
  if (!b) throw Error('本工作区没有对应的图')
  const change = reviewPacket(b,packet)
  const target = String(packet.node)
  const audit = change.action==='讨论'
  open(audit?'核对审计意见':'接收 AI 提案',caption(root(b).label+' · 第 '+b.revision+' 版'),text(item(b,target)!.label),
    ...(audit ? [text(change.text)] : [caption('建议改为'),text(change.proposal.text),text(change.proposal.why),hint('依据 · '+change.proposal.basis)]),
    hint(audit?'只追加备注，不代表验收通过。':'仅加入待审，随后可预确认看图或拒绝。'),
    action(audit?'保存为备注':'加入待审并定位',guarded(async()=>{
      await commit({token:uuid(),board:b.id,target,base:b.revision,change,reason:audit?change.text:change.proposal.why},uuid(),()=>undefined)
      go(b,target)
    }),'primary'))
}
function startProject() {
  const title = field('工程名称','',1)
  open('新建工程工作区',title,action('创建总图',guarded(async()=>{
    const b = outline(title.value,'')
    b.space={group:uuid(),id:uuid(),root:'home',key:'home'}
    await addGroup([b])
    go(b)
  }),'primary'))
}
export function projectMenu(all:Board[],b:Board) {
  const {top,boards,library} = projectContext(all,b)
  const current = library ? group(all,b) : boards
  const roots = projectRoots(all)
  const switcher = part('div','','cards')
  for (const target of roots) {
    const btn = action(projectName(target,roots),()=>go(target),'card')
    btn.dataset.project=target.id
    btn.append(part('small',target.id===top.id?'当前工程':'打开工作台 ↗'))
    switcher.append(btn)
  }
  const files = ()=>packProject(all,b)
  const kit = (ssh?[]:Object.entries(__WORKSPACE_KIT__)).map(([name,url])=>{
    const a = document.createElement('a')
    a.href=url
    a.download=name
    a.textContent='下载 '+name
    return a
  })
  const controls = remote ? row(action('导出工程包',()=>download('project.workspace.json',files()),'soft')) : row(action('导出工程包',()=>download('project.workspace.json',files()),'soft'),
    action('打开工程包',()=>choose(importSpace),'soft'),action('新建工程',startProject,'soft'))
  if (picker && !remote) controls.append(action('打开目录',guarded(()=>directory())),action('另存到空目录',guarded(()=>directory(files()))))
  return [row(action('打开总图 · '+root(top).label,()=>go(top),'primary'),hint(current.length+' 张图 · '+(remote?source:'本机副本'))),
    ...(ssh?[hint('会话绑定当前目录。切换工程请关闭工作台，再连接目标目录。')]:[caption('切换工程'),switcher]),controls,
    hint(remote?'修改写入工程主机。导出包带变动摘要，完整历史保留在主机。':library?'此处导出整个本机图集。进入工程后可单独导出。':'导出工程内的图、备注、关联、绑定路径和变动摘要。跨工程引用与本机源码目录清单不随包导出。'),
    caption('AI 接入'),row(action('接收 AI 结果',()=>choose(data=>receive(current,data)),'soft'),...kit),
    hint(ssh?'本次修改保存在远端项目的 .mindmap/ 目录中。检索使用精确和文字匹配。': '用 Node.js 24 运行 workspace.mjs。要在工程主机启用语义检索，下载 install.py 并按 SKILL.md 安装。'),
    part('pre',ssh?'在远端工程目录执行 node <Mindmap 源码根目录>/workspace.mjs .mindmap workspace.list':remote?'node workspace.mjs .mindmap workspace.list':'node workspace.mjs project.workspace.json workspace.list')]
}
export function attach(a:Controls,boards:Board[]) {
  const {board:b,n} = a
  const dest = document.createElement('select'), target = document.createElement('select')
  dest.setAttribute('aria-label','目标脑图')
  target.setAttribute('aria-label','目标节点')
  for (const other of boards) if (b!==other && b.id!==other.id) dest.add(new Option(root(other).label,keyOf(other)))
  function options() {
    target.replaceChildren()
    for (const x of find(boards,dest.value)?.items??[]) target.add(new Option(x.label,x.id))
  }
  dest.onchange=options
  options()
  const links = n.links??[]
  const save = (list:Portal[],reason:string)=>a.write({action:'关联脑图',links:list},reason)
  const add = (kind:Portal['kind'])=>{
    if (!target.value) return fail('请先在工作区新建另一张图')
    save([...links,{kind,map:dest.value,target:target.value}],(kind==='child'?'挂接子图 · ':'引用 · ')+dest.selectedOptions[0]!.text)
  }
  const title=field('新子图名称','',1)
  const create=guarded(async()=>{
    const child=outline(title.value,'')
    if (b.space) child.space={...b.space,key:child.id}
    a.write({action:'关联脑图',child,links:[...links,{map:child.id,kind:'child',target:root(child).id}]},'新建子图 · '+root(child).label)
  })
  const file=field('工程内文件路径',a.file??'',1), symbol=field('函数或实现入口','',1), tests=field('测试文件路径，可选，多个用逗号分隔','',1)
  const existing=n.files??[]
  const bind=()=>a.write({action:'绑定文件',files:[...existing,{node:n.id,file:file.value,symbol:symbol.value,tests:tests.value.split(/[,，\n]/).filter(x=>x.trim())}]},'绑定 · '+file.value)
  open('关联脑图与文件',text(n.label),hint('子图参与上级汇总。引用用于跨图查阅。解除关联会保留目标图。'),
    row(title,action('新建并挂接',create,'soft')),
    dest,target,row(action('挂接子图',()=>add('child'),'primary'),action('添加引用',()=>add('reference'),'soft')),
    ...links.map((l,i)=>action('解除 · '+(item(find(boards,l.map),l.target)?.label??l.map),()=>save(links.filter((_,j)=>i!==j),'解除关联 · '+l.map),'card')),
    caption('绑定实际文件'),file,symbol,tests,action('绑定文件',bind,'soft'),
    ...existing.map((x,i)=>action('解除 · '+x.file+' · '+x.symbol,()=>a.write({action:'绑定文件',files:existing.filter((_,j)=>i!==j)},'解除 · '+x.file),'card')))
}
export function workspaceView(a:Controls,all:Board[],show:boolean) {
  const {board:b,n} = a
  const boards = group(all,b).map(x=>x.id===b.id?b:x)
  const links = edges(boards)
  const key = keyOf(b)
  const parents = links.filter(l=>l.kind==='child' && l.map===key)
  const selected = links.filter(l=>l.from===key && l.node===n.id)
  const up = el('#parentMap')
  up.hidden=key===homeOf(b)
  up.textContent=parents.length?'↑ 上级图':'↑ 总图'
  up.onclick=()=>{
    if (!parents.length) return go(home(boards,b))
    if (parents.length===1) return go(find(boards,parents[0]!.from),parents[0]!.node)
    open('返回上级图',...parents.map(l=>action(root(find(boards,l.from)).label+' · '+item(find(boards,l.from),l.node)!.label,()=>go(find(boards,l.from),l.node),'card')))
  }
  const enter = el('#openMap')
  enter.hidden=!selected.length || !n.links?.length
  enter.textContent=selected.length>1?'打开关联':'打开'+(selected[0]?.kind==='child'?'子图':'引用')+' ↗'
  if (selected.length===1 && selected[0]!.kind==='child') {
    const dest = find(boards,selected[0]!.map)
    enter.textContent='打开 '+root(dest).label+' ↗'
  }
  const card = (l:Portal,label?:string)=>{
    const dest = find(boards,l.map)
    const child = l.kind==='child'
    const title = child ? root(dest).label : label ?? item(dest,l.target)?.label
    const button = action((title??l.map)+' ↗',()=>go(dest,l.target),'card portal')
    const stats = rollup(boards,links,l.map)
    button.append(part('small',child ? stats.maps+' 图 · '+stats.nodes+' 节点 · 待审 '+stats.pending : '引用 · '+root(dest).label))
    return button
  }
  enter.onclick=()=>selected.length===1?go(find(boards,selected[0]!.map),selected[0]!.target):open('打开关联',...selected.map(l=>card(l)))
  const attachButton = el<HTMLButtonElement>('#attachMap')
  attachButton.disabled=!!n.locked
  attachButton.onclick=()=>attach(a,boards)
  if (!show) return
  const panel = el('#detail')
  const portals = b.items.filter(x=>x.parent===n.id && x.links?.length)
  if (portals.length && !pending(n)) {
    const stats = rollup(boards,links,key)
    const block = part('div','','cards')
    block.append(caption('分支进展 · '+stats.maps+' 图 · 待审 '+stats.pending+' · 采纳 '+stats.accepted+' · 拒绝 '+stats.rejected))
    for (const l of links.filter(l=>l.from===key && portals.some(x=>x.id===l.node)))
      block.append(card(l,item(b,l.node)!.label))
    if (portals.length===b.items.filter(x=>x.parent===n.id).length && !n.state && !n.notes?.length && !n.locked && !b.snapshot) {
      panel.replaceChildren()
      const scope = projectContext(all,b)
      el('#kind').textContent=scope.library?'图集':scope.top.id===b.id?'工程总图':'子图'
      el('#title').textContent=n.label
      const tasks=descendants(boards,links,key).flatMap(x=>x.items.filter(pending).map(t=>({x,t})))
      if (tasks.length) {
        panel.append(caption('待审节点 · '+tasks.length),...tasks.slice(0,10).map(({x,t})=>{
          const btn=action(t.label,()=>go(x,t.id),'card')
          btn.append(part('small',root(x).label))
          return btn
        }))
      } else panel.append(hint('点图上 ↗ 进入子图或查看引用。'))
    }
    panel.prepend(block)
  }
  if (n.links?.length) panel.prepend(...selected.map(l=>card(l)))
  if (b.space || n.files?.length) {
    const bound = bindings(b).filter(x=>x.node===n.id)
    if (bound.length) panel.append(caption('工程绑定'),...bound.flatMap(x=>[text(x.file+' · '+x.symbol),hint(x.tests.join(' · '))]))
  }
  const refs = links.filter(l=>l.map===key && l.target===n.id && l.kind==='reference')
  if (refs.length) panel.append(caption('引用此处'),...refs.map(l=>action(root(find(boards,l.from)).label+' · '+item(find(boards,l.from),l.node)!.label,()=>go(find(boards,l.from),l.node),'card')))
}
