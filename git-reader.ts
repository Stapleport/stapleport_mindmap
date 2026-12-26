import {ensureFocus,fileFocus,loadFocus} from './git-file-focus.ts'
import {fileTree} from './git-file-tree.ts'
import {fileTarget} from './git-file-index.ts'
import type {PageBook} from './git-pages.ts'
import {mountTheme} from './src/shared/ui/theme.ts'
import {panelControls} from './src/app/workbench.ts'
import {github,repositories} from './git-client.ts'
import {catalogView,mapGroups} from './git-directory.ts'
import {applyBatch,parseBatch,type Batch,type Edit} from './git-batch.ts'
import {makeBatch,stash,validateDraft} from './git-stage.ts'
import {editNode,reviewEdits,tools,type Tool} from './git-editor.ts'
import {navigation,searchNodes} from './git-navigation.ts'
import {finishSignIn,restoreSignIn,signIn,type Login} from './git-login.ts'
import {compare,parseRequest,project,requestFor,review,type Decision,type Project,type Request} from './git-review.ts'
import {item,root,pathOf,type Board,type Item} from './src/core/board/desk-data.ts'
import {keyOf,projectContext,edges,rollup} from './src/core/board/workspace.ts'
import {el,initIcons} from './src/shared/ui/ui.ts'
import {action,caption,hint,text} from './src/shared/ui/controls.ts'
import {modal,open,download,notice,fail} from './src/shared/ui/dialog.ts'
import {graph} from './src/mod/reading/desk-map.ts'
import {studio} from './src/mod/engineering/studio.ts'
import {workspaceNavigation} from './src/mod/delivery/workspace-panel.ts'
import {defaultView,type State} from './src/mod/windows/window-layout.ts'

const callback = new URLSearchParams(location.search)
if (location.search || location.hash) history.replaceState(null,'',location.pathname)
initIcons()
mountTheme(el('#landing'))
const repo = el<HTMLInputElement>('#repo'), token = el<HTMLInputElement>('#token')
const picker = el('#repoPicker'), choices = el<HTMLSelectElement>('#repositories')
const message = el<HTMLTextAreaElement>('#message'), feedback = el<HTMLTextAreaElement>('#feedback')
const reader = el('#reader'), detail = el('#detail'), status = el('#status')
const requests = el('#requests'), reviewBox = el('#review')
const state:State = {selected:'',tab:'review',mode:'独立',pane:'full',surface:'studio',view:defaultView()}
let api:ReturnType<typeof github>, main:Project, working:Project, board:Board, node:Item, all:Board[]
let catalog:ReturnType<typeof catalogView>, navigate:ReturnType<typeof navigation>, map:ReturnType<typeof graph>
const display = ()=>catalog?.display ?? board
const currentFolder = ()=>catalog?.folders.get(node.id)
const metadata = ()=>working.data.maps.find(m=>m.id===keyOf(board))!
let issues:Awaited<ReturnType<typeof api.issues>> = []
let candidate:{number:number,request:Request|Batch,diff:ReturnType<typeof compare>}|undefined
let busy = false
let book:PageBook
let granted:string[] = [], loginToken:Login['token'] = '', repository = ''
const repositoryIds = new Map<string,number>()
const session = ()=>typeof loginToken==='string'?undefined:loginToken
const draft = new Map<string,string>()
const draftKey = ()=>JSON.stringify([main.sha,keyOf(board),node.id])
message.oninput = ()=>changes?describeBatch(message.value):draft.set(draftKey(),message.value)

function paragraph(text:string) {
  const p = document.createElement('p')
  p.textContent = text
  return p
}
function notify(text:string,error=false) {
  const host = reader.hidden ? el('#error') : status
  host.textContent = text
  host.classList.toggle('error',error)
  if (error && !reader.hidden) notice(text)
}
function run(task:()=>Promise<void>) {
  if (busy) return
  busy = reader.inert = el('#session').inert = el('#login').inert = true
  el('#sync').inert = true
  notify('正在连接 GitHub…')
  task().catch(e=>notify(e instanceof Error?e.message:'请求失败',true)).finally(()=>{
    busy = reader.inert = el('#session').inert = el('#login').inert = el('#sync').inert = false
  })
}
function tab(name:string) {
  state.tab = name
  el('#reviewTab').hidden = name!=='review'
  el('#historyTab').hidden = name!=='history'
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]'))
    b.setAttribute('aria-pressed',String(b.dataset.tab===name))
  detail.scrollTop = 0
}
function pane() {
  document.body.dataset.pane = state.pane
  el('#drawer').textContent = state.pane==='graph'?'工具':'收起工具'
  el('#drawer').setAttribute('aria-expanded',String(state.pane!=='graph'))
  document.documentElement.style.setProperty('--panel',state.view.panel?state.view.panel+'px':'clamp(302px,20vw,365px)')
}
let storage:ReturnType<typeof stash>
let changes:Batch|undefined, description = '', volatile = false, warning = ''
const count = ()=>changes?.edits.length ?? 0
const stageList = el<HTMLButtonElement>('#stageList')
const memoryHint = '最新修改只保存在内存中。刷新或关闭前请先发送或导出。'
function store(batch:Batch) {
  volatile = !storage.save(batch)
  changes = batch
  if (volatile) notice(memoryHint)
  stageList.textContent = (volatile?'内存暂存 ':'暂存 ')+count()
}
function describeBatch(value:string) {
  if (!changes || warning || busy) return
  const batch = makeBatch(changes.baseCommit,changes.edits,value)
  try {
    validateDraft(batch)
    storage.assertCurrent()
  } catch (e) {
    message.value = description
    const input = document.querySelector<HTMLTextAreaElement>('#stageMessage')
    if (input) input.value = description
    return fail(e)
  }
  description = value
  message.value = value
  void storage.exclusive(()=>store(batch)).catch(error=>{
    volatile = true
    stageList.textContent = '内存暂存 '+count()
    fail(error)
  })
}
function updateDraft(task:()=>void) {
  if (busy) return
  busy = modal.inert = true
  void storage.exclusive(task).catch(fail).finally(()=>{ busy = modal.inert = false })
}
function show(project:Project,key?:string,id?:string,file?:string) {
  working = project
  all = [...working.boards.values()]
  navigate = navigation(working,()=>board,select,()=>run(async()=>{
    await complete()
    searchNodes(working,select)
  }))
  const target = working.boards.get(key ?? '') ?? working.boards.get(working.data.root)!
  select(target,id,file)
}
function redisplay(key:string,id?:string,file?:string) {
  main = book.main
  show(changes && !warning?preview(changes):main,key,id,file)
  notify(warning || book.progress,!!warning)
}
async function complete() {
  notify('正在核对完整工程包…')
  await book.everything()
  redisplay(keyOf(board),node.id,state.file)
}
function openFile(file:string) {
  run(async()=>{
    const paths = await book.paths()
    await book.ensureMany((paths.get(file)??[]).map(i=>main.data.maps[i]!.id))
    main = book.main
    const next = changes && !warning?preview(changes):main
    const hit = fileTarget(next.data,file,keyOf(board),node.id)
    show(next,hit.key,hit.id,file)
    notify(warning || book.progress,!!warning)
  })
}
function preview(batch:Batch) {
  return project({sha:main.sha,workspace:applyBatch(main.data,batch)})
}
function stage(edit:Edit) {
  if (warning) return
  const batch = makeBatch(main.sha,[...changes?.edits??[],edit],description)
  const next = preview(batch)
  const id = edit.op==='add'?edit.id:edit.op==='archive'?item(board,edit.node)?.parent:edit.node
  store(batch)
  show(next,edit.map,id)
  notify(volatile?memoryHint:'已暂存到此浏览器 · '+count()+' 项，核对后统一发 Issue')
}
function clearChanges(key=keyOf(board),id=node.id) {
  if (!storage.save() && storage.retained) throw Error('未能清除本机暂存，请检查浏览器存储后重试。')
  changes = undefined
  description = warning = ''
  volatile = false
  show(main,key,id)
}
function undo() { updateDraft(undoLast) }
function undoLast() {
  if (warning || !changes) return
  const last = changes.edits.at(-1)!
  if (count()===1) clearChanges(last.map,last.node)
  else {
    const batch = makeBatch(main.sha,changes.edits.slice(0,-1),description)
    const next = preview(batch)
    store(batch)
    show(next,last.map,last.node)
  }
  notify('已撤销上一项 · 暂存 '+count()+' 项')
}
function startEdit(tool:Tool,file?:string) {
  if (busy || currentFolder() || warning) return
  const edit = ()=>editNode(working,board,node.id,tool,entry=>updateDraft(()=>stage(entry)),file)
  if (changes && tool!=='attachMap') edit()
  else run(async()=>{
    if (tool==='attachMap' && book.missing.size) await complete()
    await storage.identify()
    storage.assertCurrent()
    notify('点击「暂存修改」后，同一浏览器重开仓库可继续编辑')
    edit()
  })
}
function checklist() {
  if (busy || !changes) return
  const problem = warning || (JSON.stringify(working.data)===JSON.stringify(main.data)?'整批没有实际变化，请撤销或放弃。':'')
  reviewEdits(repository,main,changes,description,problem,{
    locked:!!warning,
    change:describeBatch,undo,discard:()=>updateDraft(()=>{
      clearChanges()
      notify('已放弃暂存 · 当前为主分支')
    }),
    send:body=>{
      if (busy || problem) return
      run(async()=>{
        const button = el<HTMLButtonElement>('#stageSend')
        button.disabled = true
        modal.inert = true
        try {
          storage.assertCurrent()
          const current = await api.read()
          if (current.sha!==main.sha) {
            await refresh(api)
            throw Error(warning || '主分支已变化，请重新核对。')
          }
          const verified = await book.verify(current)
          applyBatch(verified.data,changes!)
          const existing = (await api.issues()).find(i=>i.body===body && i.state==='open')
          const number = await storage.exclusive(async()=>{
            storage.assertCurrent()
            const id = existing?.number ?? await api.issue('[Mindmap] 批量修改 · '+count()+' 项',body)
            try { clearChanges() }
            catch { throw Error('Issue #'+id+' 已存在，本机暂存未清除。请核对后手动放弃，勿重复发送。') }
            return id
          })
          await loadIssues((existing?'已有相同的':'已发起')+' Issue #'+number+' · 等待 Agent 处理')
        } catch (e) {
          button.disabled = !!warning
          fail(e)
          throw e
        } finally { modal.inert = false }
      })
    }
  })
}
stageList.onclick = checklist
el('#undo').onclick = undo
function bindDesk() {
  document.body.classList.add('studio')
  state.view.collapsed = innerHeight<920 && !book.bindings && !working.data.maps.some(m=>m.bindings?.length)
  if (innerWidth<=760 && catalogView(working.boards.get(working.data.root)!,working.boards)) state.pane = 'graph'
  el('#reader header').insertBefore(el('#themeButton'),el('#help'))
  el('#reader nav').append(el('#session'))
  el('#detail').append(el('#reviewTab'),el('#historyTab'))
  el('#queue').append(status)
  for (const id of ['#projectTrees','#treeSwitch','#relations']) el(id).hidden = false
  el('#workbenchMode').textContent = 'GitHub · 本地编辑'
  el('#projectMenu').textContent = '切换仓库'
  el('#projectMenu').onclick = ()=>session()
    ? open('当前仓库',text(repository),hint('切换后仍保持登录。单条留言和仅保存在内存的改动会丢失，请先保存。'),
      action('选择其他仓库',()=>{
        if (session()?.remember()) location.replace(location.pathname)
        else fail('无法保存切换状态，请先导出修改，再断开登录。')
      },'primary'),action('断开并退出登录',()=>el('#disconnect').click()))
    : open('当前仓库',text(repository),hint('断开后需重新连接。本机暂存仍会保留，单条留言和内存修改会丢失。'),
      action('断开并切换仓库',()=>el('#disconnect').click(),'primary'))
  el('#close').onclick = ()=>modal.close()
  el('#undo').hidden = true
  el('#guide article').replaceChildren(
    text('点顶部图名切图。工程目录按实际路径列出已关联文件，可查中文备注和原名。点业务节点，工程目录会展开并高亮对应文件。用 ↑ ↓ 逐个查看，点文件回到对应节点。业务树自动预览下级，＋ 和 − 逐层展开或收起。点 ↗ 进入关联图，点数字展开或收起分支。拖动分隔线调整面板大小。点「工具」打开确认、留言和记录。'),
    text('点「暂存修改」将改动和批次说明保存在此浏览器。用同一账号重开仓库可继续编辑。单条留言只留在当前页面。点顶部「暂存」核对、导出或合发一条 Issue。发送成功或放弃后清空本批暂存。'),
    el('#guide dl'))
  el('[data-tab=review]').textContent='确认'
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.onclick = ()=>tab(b.dataset.tab!)
  el('#share').onclick = ()=>run(async()=>{
    await complete()
    download('project.workspace.json',main.data)
  })
  el('#share').title = '导出当前主分支的工程包'
  el('#summaryBtn').onclick = ()=>{
    const summary = rollup(all,edges(all),working.data.root,working.data,book.missing)
    const {labels} = mapGroups(working.boards,working.data.root)
    open('回看结果',text(summary.maps+' 张图 · '+summary.nodes+' 个节点 · 待审 '+summary.pending),
      ...all.map(b=>action(labels.get(keyOf(b))+' · '+(book.missing.get(keyOf(b))??b.items.length)+' 节点',()=>select(b),'card')),
      action('导出主分支工程包',()=>el('#share').click(),'primary'))
  }
  panelControls(state,pane,()=>{})
  pane()
}
function pick(id:string,file?:string) { select(board,id,file) }
function visit(id:string,target?:string,file?:string) { select(all.find(b=>b.id===id)!,target,file) }
function select(target:Board,id?:string,file?:string,follow=true) {
  modal.close()
  const key = keyOf(target)
  if (book.missing.has(key)) {
    run(async()=>{
      notify('正在读取「'+root(target).label+'」…')
      await ensureFocus(book,key,file?undefined:id)
      redisplay(key,id,file)
    })
    return
  }
  const nextCatalog = board===target ? catalog : catalogView(target,working.boards)
  const shown = nextCatalog?.display ?? target
  const selected = id && item(shown,id) || root(shown)
  const bindings = book.bindings || working.data.maps.some(m=>m.bindings?.length)
  const focus = bindings && fileFocus(shown,selected,working.boards,book.missing,file,!!id && follow)
  if (focus && focus.load.length && !busy) {
    run(async()=>{
      notify('正在定位关联文件…')
      await loadFocus(book,shown,selected,focus)
      redisplay(key,id)
    })
    return
  }
  if (!board || keyOf(target)!==keyOf(board)) {
    const {panel,sourceWidth,logicWidth,relationHeight,collapsed,spacing} = state.view
    state.view = {...defaultView(),panel,sourceWidth,logicWidth,relationHeight,collapsed,spacing}
  }
  board = target
  catalog = nextCatalog
  node = selected
  state.selected = node.id
  state.file = file
  const folder = currentFolder()
  const path = pathOf(shown,node)
  el('#library span').textContent = root(board).label
  el('#library').title = '切换脑图 · '+keyOf(board)
  studio({board:shown,n:node,pick},state,path,projectContext(all,shown),{},{
    visit,pick,save:()=>{},note:()=>startEdit('annotate'),exception:()=>startEdit('exception'),
    catalog:focus?()=>fileTree(book,working,focus,openFile,()=>run(complete),message=>notify(message,true)):navigate,
    missing:book.missing,loadMaps:keys=>run(async()=>{
      await book.ensureMany(keys)
      redisplay(keyOf(board),node.id,state.file)
    })
  })
  if (book.missing.size && bindings && !state.file) {
    const title = el('#relationTitle')
    title.textContent += ' · 已加载范围'
    title.title = '仅统计已加载的分图。点「查全部关联」查询整个工程。'
    const empty = el('#relationRows').querySelector('.hint')
    if (empty) empty.textContent = '已加载的分图中暂无关联。点「查全部关联」查询整个工程。'
    el('#logicTree input').after(action('查全部关联',()=>run(complete),'tree-tool'))
  }
  el('#conversation').hidden = !!folder
  stageList.hidden = !changes
  stageList.textContent = (volatile?'内存暂存 ':'暂存 ')+count()
  el('#undo').hidden = !changes || !!warning
  el('#conversation label').textContent = changes?'整批修改说明':'给 Agent 留言'
  message.placeholder = changes?'给 Agent 的说明（可选）':'你想讨论或调整这个节点的什么内容？'
  message.value = changes ? description : folder ? '' : draft.get(draftKey()) ?? ''
  message.disabled = !!warning
  el('#send').textContent = changes?'核对暂存 · '+count()+' 项':'发起 Issue'
  el('#sendHelp').textContent = warning || (changes?'核对所有图的暂存修改，统一发一条 Issue，由你的 Agent 提交。':'将图和节点编号、主分支版本及留言发到当前私库。由你接入的 Agent 读取和处理。')
  const meta = metadata()
  const pending = meta.pending?.includes(node.id)
  el('#kind').textContent = folder?'图集目录':node.locked?'锁定 · 仅讨论':pending?'待审 · 仅讨论':changes?'暂存预览':'可编辑'
  el('#title').textContent = node.label
  el('#saved').textContent = changes?'GitHub · 暂存 '+count()+' 项':'GitHub · 第 '+board.revision+' 版'
  el('#saved').textContent += ' · '+book.progress
  el('#saved').title = '仓库内容只读，修改由 Agent 提交'
  const details = el('#details')
  details.replaceChildren()
  workspaceNavigation(shown,node,all,true,(b,id)=>select(working.boards.get(keyOf(b))!,id),details,working.data,book.missing)
  if (catalog && node===root(shown) && catalog.folders.size) {
    const stats = rollup(all,edges(all),keyOf(board),working.data,book.missing)
    details.append(caption('分支进展 · '+stats.maps+' 图 · 待审 '+stats.pending))
    for (const [key,f] of catalog.folders)
      details.append(action(f.name+' · '+f.entries.length+' 张',()=>pick(key),'card portal'))
  }
  for (const note of node.notes ?? []) details.append(text(note))
  for (const id of Object.keys(tools) as Tool[]) {
    const button = el<HTMLButtonElement>('#'+id)
    button.disabled = !!warning || !!folder || !!node.locked || !!pending || id==='archive' && !node.parent
    button.title = warning || (button.disabled?'请选择可修改的真实节点':tools[id]+' · 在浏览器暂存')
    button.onclick = ()=>startEdit(id,file)
  }
  const records = (Array.isArray(meta.history)?meta.history:[]).slice(-100).filter(r=>r && typeof r.focus==='string' && typeof r.action==='string' && Number.isSafeInteger(r.revision)).reverse()
  el('#historyTab').replaceChildren(caption('工程包记录 · '+records.length),
    ...records.map(r=>action('第 '+r.revision+' 版 · '+r.action+' · '+(item(board,r.focus)?.label ?? r.focus),
      ()=>{if (item(board,r.focus)) pick(r.focus)},'card')))
  tab('review')
  renderIssues()
  map ??= graph(display,()=>state.selected,()=>state.view,pick,()=>{},undefined,{
    boards:()=>all,visit,catalog:()=>!!catalog,blocked:()=>busy || reader.hidden,
    enter:id=>{ select(board,id,undefined,false); el('#openMap').click() }
  })
  map.render()
}
function renderIssues() {
  requests.replaceChildren()
  reviewBox.hidden = true
  candidate = undefined
  feedback.value = ''
  if (currentFolder()) return
  for (const issue of issues) {
    const req = parseRequest(issue.body) ?? parseBatch(issue.body)
    if (!req) continue
    const matches = (e:{map:string,node:string})=>e.map===keyOf(board) && e.node===node.id
    if (req.format==='mindmap-batch/1') {
      if (!(keyOf(board)===main.data.root && !node.parent) && !req.edits.some(matches)) continue
    } else if (!matches(req)) continue
    const row = document.createElement('article')
    const link = document.createElement('a')
    link.href = 'https://github.com/'+repository+'/issues/'+issue.number
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
    link.textContent = '#'+issue.number+' · '+(issue.state==='closed'?'已关闭':'进行中')+' ↗'
    if (req.format==='mindmap-batch/1') link.textContent += ' · 批量 '+req.edits.length+' 项'
    row.append(link,paragraph(req.message))
    if (issue.state==='open' && req.baseCommit===main.sha) {
      const preview = action('查看提案',()=>run(async()=>{
        reviewBox.hidden = true
        candidate = undefined
        const diff = await readDiff(issue.number,req)
        candidate = {number:issue.number,request:req,diff}
        el('#change').textContent = '#'+issue.number+' · '+diff.proposalCommit.slice(0,8)
        el('#before').textContent = diff.before
        el('#after').textContent = diff.after
        feedback.value = ''
        reviewBox.hidden = false
        reviewBox.scrollIntoView({block:'nearest'})
        notify('请核对提案。采纳后仍需 Agent 处理。')
      }))
      preview.className = 'preview'
      row.append(preview)
    } else if (issue.state==='open') row.append('主分支已更新')
    requests.append(row)
  }
  if (!requests.childElementCount) requests.textContent = '这个节点还没有 Issue。'
}
async function loadIssues(result:string) {
  try {
    issues = await api.issues()
    renderIssues()
    notify(result)
  } catch (e) {
    issues = []
    renderIssues()
    requests.textContent = '无法读取 Issues，请检查权限。仍可查看脑图。'
    notify(result+' · Issues 未刷新。'+(e instanceof Error?e.message:''),true)
  }
}
async function refresh(client:ReturnType<typeof github>,name=repository,current?:PageBook) {
  const next = current ?? await client.open()
  const first = reader.hidden
  const key = board && keyOf(board), id = node?.id
  if (key && next.main.boards.has(key)) await ensureFocus(next,key,id)
  book = next
  main = working = book.main
  api = client
  repository = name
  clearLogin()
  issues = []
  if (first) {
    storage = stash(api,name,()=>localStorage,()=>sessionStorage)
    try {
      changes = await storage.restore()
      volatile = !!changes && !storage.persisted
      if (changes && changes.message!==makeBatch(changes.baseCommit,changes.edits).message) description = changes.message
    } catch (e) { notice((e as Error).message) }
  }
  warning = ''
  if (changes) {
    if (changes.baseCommit!==main.sha) warning = '主分支已变化。请先导出旧暂存并放弃，再基于新版编辑。'
    else {
      try {
        await book.restore(changes)
        main = book.main
        working = preview(changes)
      } catch { main = working = book.main; warning = '暂存未能加载，请重试刷新。仍无法恢复时，请先导出再放弃。' }
    }
  }
  el('#welcome').hidden = el('#landing').hidden = true
  if (reader.hidden) bindDesk()
  reader.hidden = el('#session').hidden = status.hidden = false
  el('#project').textContent = repository
  el('#version').textContent = 'main · '+main.sha.slice(0,8)
  show(working,key,id)
  notify('已读取主分支 · 正在读取 Issues…')
  await loadIssues(warning || (volatile?memoryHint:changes?'已恢复暂存 · '+count()+' 项':'已读取主分支 · 可本地编辑'))
  if (warning) notice(warning)
  const previous = storage.previous
  if (previous!==null) {
    open('发现两份暂存',text('画布显示此浏览器已保存的修改。当前标签页还有另一份旧版暂存，请先导出需要的副本。'),
      action('导出旧版暂存',()=>download('mindmap-previous.json',previous)),
      action('放弃旧版暂存',()=>{
        if (!confirm('放弃此标签页的旧版暂存，保留当前浏览器中的批次？')) return
        try { storage.clearLegacy(); modal.close() } catch (error) { fail(error) }
      }))
  }
}
async function readDiff(number:number,req:Request|Batch) {
  const current = await api.read()
  if (current.sha!==main.sha) throw Error('主分支已变化，请刷新后重新提议')
  let proposed
  try { proposed = await api.read('agent/issue-'+number) }
  catch (e) {
    if (e instanceof Error && e.message.includes('404')) throw Error('尚未找到提案分支，请等待 Agent 推送后再查看')
    throw e
  }
  return compare(project(current),project(proposed),req)
}
function respond(decision:Decision) {
  run(async()=>{
    if (!candidate) throw Error('请先选择提案')
    const {number,request,diff} = candidate
    const reply = review(diff,decision,feedback.value)
    const latest = await readDiff(number,request)
    if (latest.proposalCommit!==diff.proposalCommit) throw Error('提案已变化，请重新审阅')
    const source = issues.find(issue=>issue.number===number)
    if (!source) throw Error('Issue 已变化，请刷新列表后重新审阅')
    await api.comment(number,JSON.stringify(reply,null,2),source.body)
    candidate = undefined
    reviewBox.hidden = true
    feedback.value = ''
    notify('已回复 Issue #'+number+' · 等待 Agent 处理')
  })
}
el('#accept').onclick = ()=>respond('accept')
el('#reject').onclick = ()=>respond('reject')
el('#discuss').onclick = ()=>respond('discuss')
el('#send').onclick = ()=>changes?checklist():run(async()=>{
  if (currentFolder()) throw Error('请选择真实节点再留言')
  const req = requestFor(main.sha,board,node.id,message.value)
  if (await api.head()!==main.sha) throw Error('主分支已变化，请保留留言并刷新后重试')
  const number = await api.issue('[Mindmap] '+keyOf(board)+' / '+node.id,JSON.stringify(req,null,2))
  message.value = ''
  draft.delete(draftKey())
  await loadIssues('已发起 Issue #'+number+' · 等待 Agent 处理')
})
el('#reload').onclick = ()=>run(()=>loadIssues('已刷新 Issues'))
el('#sync').onclick = ()=>run(()=>refresh(api))
function clearLogin() {
  if (!session()) loginToken = ''
  repo.value = token.value = ''
  choices.replaceChildren()
  repositoryIds.clear()
  granted = []
  picker.hidden = true
  el('#start').hidden = false
}
async function discover() {
  granted = []
  repositoryIds.clear()
  choices.replaceChildren()
  el('#choices').hidden = el('#empty').hidden = true
  granted = await repositories(loginToken,(name,id)=>repositoryIds.set(name,id))
  choices.replaceChildren(...granted.map(name=>new Option(name,name)))
  el('#choices').hidden = !granted.length
  el('#empty').hidden = !!granted.length
  notify('')
}
el('#sign-in').onclick = ()=>run(async()=>{
  token.value = ''
  await signIn()
})
el('#rescan').onclick = ()=>run(discover)
async function openRepository(name:string) {
  if (!granted.includes(name)) throw Error('请从授权列表中选择仓库')
  const client = github(name,loginToken,repositoryIds.get(name))
  const snapshot = await client.open()
  const saved = session()?.lastRepository()===client.repositoryId || session()?.remember(client.repositoryId)
  await refresh(client,name,snapshot)
  if (saved===false) notify('浏览器未能记住仓库，请允许本站使用本地存储。',true)
}
el('#open').onclick = ()=>run(()=>openRepository(choices.value))
el('#manual').onsubmit = e=>{
  e.preventDefault()
  run(async()=>{
    const name = repo.value.trim()
    const secret = token.value.trim()
    token.value = ''
    await refresh(github(name,secret),name)
  })
}
el('#leave').onclick = el('#disconnect').onclick = ()=>{
  if (busy) return
  if (changes && !confirm(volatile?'最新修改仅保存在内存中，断开将丢失这些修改。确定断开？':
    '断开后，暂存仍保留在此浏览器。共用设备请先导出并放弃暂存。确定断开？')) return
  modal.close()
  run(async()=>{
    await session()?.logout()
    location.replace(location.pathname)
  })
}
window.addEventListener('pagehide',()=>{
  clearLogin()
  message.value = feedback.value = ''
  draft.clear()
  reader.hidden = el('#session').hidden = status.hidden = true
})
window.addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })
run(async()=>{
  const returning = callback.has('code') || callback.has('error') || callback.has('state')
  notify(returning?'正在完成 GitHub 登录…':'正在恢复登录…')
  let login:Login|undefined
  try {
    login = returning ? await finishSignIn(callback) : await restoreSignIn()
  } finally {
    el('#start').hidden = !!login
  }
  if (!login) return notify('')
  loginToken = login.token
  const active = session()
  active?.watch(error=>notify(error.message,true),()=>location.replace(location.pathname))
  el<HTMLAnchorElement>('#install').href = login.install
  const previous = active?.lastRepository()
  notify(previous?'正在恢复上次打开的仓库…':'正在读取授权仓库…')
  try {
    await discover()
    if (!previous) return
    const name = granted.find(name=>repositoryIds.get(name)===previous)
    if (!name) return notify('上次打开的仓库已不在授权列表中，请重新选择或调整授权。',true)
    choices.value = name
    notify('正在打开 '+name+'…')
    await openRepository(name)
  } finally {
    picker.hidden = !reader.hidden
  }
})
