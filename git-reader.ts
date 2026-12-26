// Load base styles before the canvas in both workbench entries.
import {mountTheme} from './src/shared/ui/theme.ts'
import {panelControls} from './src/app/workbench.ts'
import {github,repositories} from './git-client.ts'
import {catalogView,mapGroups} from './git-directory.ts'
import {navigation} from './git-navigation.ts'
import {finishSignIn,signIn} from './git-login.ts'
import {compare,parseRequest,project,requestFor,review,type Decision,type Project,type Request} from './git-review.ts'
import {item,root,pathOf,type Board,type Item} from './src/core/board/desk-data.ts'
import {keyOf,projectContext,edges,rollup} from './src/core/board/workspace.ts'
import {el,initIcons} from './src/shared/ui/ui.ts'
import {action,caption,hint,text} from './src/shared/ui/controls.ts'
import {modal,open,download,notice} from './src/shared/ui/dialog.ts'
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
let api:ReturnType<typeof github>, main:Project, board:Board, node:Item, all:Board[]
let catalog:ReturnType<typeof catalogView>, navigate:ReturnType<typeof navigation>, map:ReturnType<typeof graph>
const display = ()=>catalog?.display ?? board
const currentFolder = ()=>catalog?.folders.get(node.id)
const metadata = ()=>main.data.maps.find(m=>m.id===keyOf(board))!
let issues:Awaited<ReturnType<typeof api.issues>> = []
let candidate:{number:number,request:Request,diff:ReturnType<typeof compare>}|undefined
let busy = false
let showBindings = false
let granted:string[] = [], loginToken = '', repository = ''
const draft = new Map<string,string>()
const draftKey = ()=>JSON.stringify([main.sha,keyOf(board),node.id])
message.oninput = ()=>draft.set(draftKey(),message.value)

function paragraph(text:string) {
  const p = document.createElement('p')
  p.textContent = text
  return p
}
function notify(text:string,error=false) {
  const host = reader.hidden ? el('#error') : status
  host.textContent = text
  host.classList.toggle('error',error)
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
function draftAction(instruction:string) {
  if (currentFolder()) return
  state.pane = 'full'
  pane()
  tab('review')
  const next = message.value ? message.value+'\n'+instruction : instruction
  if (next.length>message.maxLength) return notice('请先精简当前留言，再添加请求。')
  draft.set(draftKey(),message.value=next)
  message.focus()
  message.setSelectionRange(next.length,next.length)
  message.scrollIntoView({block:'nearest'})
}
const tasks = [
  ['child','请在此节点下新增子节点，内容为'],
  ['edit','请将此节点文字改为'],
  ['attachMap','请为此节点关联以下脑图或文件'],
  ['archive','请核对并归档当前分支。'],
  ['annotate','请为此节点记录备注'],
  ['exception','请为此节点补充例外情况']
] as const
function bindDesk() {
  document.body.classList.add('studio')
  state.view.collapsed = innerHeight<920 && !main.data.maps.some(m=>m.bindings?.length)
  if (innerWidth<=760 && catalogView(main.boards.get(main.data.root)!)) state.pane = 'graph'
  el('#reader header').insertBefore(el('#themeButton'),el('#help'))
  el('#reader nav').append(el('#session'))
  el('#detail').append(el('#reviewTab'),el('#historyTab'))
  el('#queue').append(status)
  for (const id of ['#projectTrees','#treeSwitch','#relations']) el(id).hidden = false
  el('#workbenchMode').textContent = 'GitHub · 工程包只读'
  el('#projectMenu').textContent = '切换仓库'
  el('#projectMenu').onclick = ()=>open('当前仓库',text(repository),hint('断开后需重新连接，未发送的草稿会清空。'),
    action('断开并切换仓库',()=>el('#disconnect').click(),'primary'))
  el('#close').onclick = ()=>modal.close()
  el('#undo').hidden = true
  el('#guide article').replaceChildren(
    text('点左侧图集切图，或从「架构与业务」定位节点。点 ↗ 进入关联图，点数字展开或收起分支。拖动分隔线调整面板大小。点「工具」打开确认、留言和记录。'),
    text('GitHub 工程包只读。新增、修改和关联操作准备一条留言，点「发起 Issue」才会发送。Agent 提交后，点刷新读取最新版本。导出会下载当前主分支的完整工程包。'),
    el('#guide dl'))
  el('[data-tab=review]').textContent='确认'
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.onclick = ()=>tab(b.dataset.tab!)
  el('#share').onclick = ()=>download('project.workspace.json',main.data)
  el('#share').title = '导出当前主分支的工程包'
  el('#summaryBtn').onclick = ()=>{
    const summary = rollup(all,edges(all),main.data.root,main.data)
    const {labels} = mapGroups(main.boards,main.data.root)
    open('回看结果',text(summary.maps+' 张图 · '+summary.nodes+' 个节点 · 待审 '+summary.pending),
      ...all.map(b=>action(labels.get(keyOf(b))+' · '+b.items.length+' 节点',()=>select(b),'card')),
      action('导出工程包',()=>el('#share').click(),'primary'))
  }
  panelControls(state,pane,()=>{})
  pane()
}
function pick(id:string,file?:string) { select(board,id,file) }
function visit(id:string,target?:string,file?:string) { select(all.find(b=>b.id===id)!,target,file) }
function select(target:Board,id?:string,file?:string) {
  modal.close()
  if (target!==board) {
    board = target
    catalog = catalogView(board)
    const {panel,sourceWidth,logicWidth,relationHeight,collapsed,spacing} = state.view
    state.view = {...defaultView(),panel,sourceWidth,logicWidth,relationHeight,collapsed,spacing}
  }
  const shown = display()
  node = id && item(shown,id) || root(shown)
  state.selected = node.id
  state.file = file
  const folder = currentFolder()
  const path = pathOf(shown,node)
  el('#library span').textContent = root(board).label
  el('#library').title = '切换脑图 · '+keyOf(board)
  const bindings = main.data.maps.some(m=>m.bindings?.length)
  const paths = bindings && showBindings
  studio({board:shown,n:node,pick},state,path,projectContext(all,shown),{},{
    visit,pick,catalog:paths?undefined:navigate,save:()=>{},note:()=>draftAction(tasks[4][1]),exception:()=>draftAction(tasks[5][1])
  })
  if (bindings) el('#logicTree input').after(action(paths?'查看工程图集':'查看关联路径',()=>{
    showBindings = !paths
    const input = el<HTMLInputElement>('#sourceTree input')
    input.value = ''
    input.placeholder = '查文件或函数'
    input.setAttribute('aria-label',input.placeholder)
    el('#sourceTree .tree-list').replaceChildren()
    pick(node.id)
    el('#treeSwitch button').click()
  },'tree-tool'))
  el('#conversation').hidden = !!folder
  message.value = folder ? '' : draft.get(draftKey()) ?? ''
  const meta = metadata()
  const pending = meta.pending?.includes(node.id)
  el('#kind').textContent = folder?'图集目录':node.locked?'锁定 · 仅讨论':pending?'待审 · 仅讨论':'只读'
  el('#title').textContent = node.label
  el('#saved').textContent = 'GitHub · 第 '+board.revision+' 版'
  const details = el('#details')
  details.replaceChildren()
  workspaceNavigation(shown,node,all,true,(b,id)=>select(main.boards.get(keyOf(b))!,id),details,main.data)
  if (catalog && node===root(shown) && catalog.folders.size) {
    const stats = rollup(all,edges(all),keyOf(board),main.data)
    details.append(caption('分支进展 · '+stats.maps+' 图 · 待审 '+stats.pending))
    for (const [key,f] of catalog.folders)
      details.append(action(f.name+' · '+f.entries.length+' 张',()=>pick(key),'card portal'))
  }
  for (const note of node.notes ?? []) details.append(text(note))
  for (const [id,instruction] of tasks) {
    const button = el<HTMLButtonElement>('#'+id)
    button.disabled = !!folder || !!node.locked || !!pending || id==='archive' && !node.parent
    button.title = button.disabled?'请选择可修改的真实节点':'编写给 Agent 的请求，确认后发送 Issue'
    button.onclick = ()=>draftAction(instruction+(id==='attachMap' && file?' '+file:''))
  }
  const records = (Array.isArray(meta.history)?meta.history:[]).slice(-100).filter(r=>r && typeof r.focus==='string' && typeof r.action==='string' && Number.isSafeInteger(r.revision)).reverse()
  el('#historyTab').replaceChildren(caption('工程包记录 · '+records.length),
    ...records.map(r=>action('第 '+r.revision+' 版 · '+r.action+' · '+(item(board,r.focus)?.label ?? r.focus),
      ()=>{if (item(board,r.focus)) pick(r.focus)},'card')))
  tab('review')
  renderIssues()
  map ??= graph(display,()=>state.selected,()=>state.view,pick,()=>{},undefined,{
    boards:()=>all,visit,catalog:()=>!!catalog,blocked:()=>busy || reader.hidden,
    enter:id=>{ pick(id); el('#openMap').click() }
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
    const req = parseRequest(issue.body)
    if (!req || req.map!==keyOf(board) || req.node!==node.id) continue
    const row = document.createElement('article')
    const link = document.createElement('a')
    link.href = 'https://github.com/'+repository+'/issues/'+issue.number
    link.target = '_blank'
    link.rel = 'noreferrer noopener'
    link.textContent = '#'+issue.number+' · '+(issue.state==='closed'?'已关闭':'进行中')+' ↗'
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
async function refresh(client:ReturnType<typeof github>,name=repository) {
  const snapshot = project(await client.read())
  const target = snapshot.boards.get(board && keyOf(board)) ?? snapshot.boards.get(snapshot.data.root)!
  const id = board && keyOf(board)===keyOf(target) ? node?.id : undefined
  main = snapshot
  api = client
  repository = name
  clearLogin()
  issues = []
  el('#welcome').hidden = el('#landing').hidden = true
  if (reader.hidden) bindDesk()
  reader.hidden = el('#session').hidden = status.hidden = false
  all = [...main.boards.values()]
  showBindings = false
  navigate = navigation(main,()=>board,select)
  el('#project').textContent = repository
  el('#version').textContent = 'main · '+main.sha.slice(0,8)
  select(target,id)
  notify('已读取主分支 · 正在读取 Issues…')
  await loadIssues('已读取主分支 · 工程包只读')
}
async function readDiff(number:number,req:Request) {
  const current = await api.read()
  if (current.sha!==main.sha) throw Error('主分支已变化，请刷新后重新提议')
  let proposed
  try { proposed = await api.read('agent/issue-'+number) }
  catch (e) {
    if (e instanceof Error && e.message.includes('404')) throw Error('尚未找到提案分支，请等待 Agent 推送后再查看')
    throw e
  }
  return compare(main,project(proposed),req)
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
el('#send').onclick = ()=>run(async()=>{
  if (currentFolder()) throw Error('请选择真实节点再留言')
  const req = requestFor(main.sha,board,node.id,message.value)
  if ((await api.read()).sha!==main.sha) throw Error('主分支已变化，请保留留言并刷新后重试')
  const number = await api.issue('[Mindmap] '+keyOf(board)+' / '+node.id,JSON.stringify(req,null,2))
  message.value = ''
  draft.delete(draftKey())
  await loadIssues('已发起 Issue #'+number+' · 等待 Agent 处理')
})
el('#reload').onclick = ()=>run(()=>loadIssues('已刷新 Issues'))
el('#sync').onclick = ()=>run(()=>refresh(api))
function clearLogin() {
  loginToken = repo.value = token.value = ''
  choices.replaceChildren()
  granted = []
  picker.hidden = true
  el('#start').hidden = false
}
async function discover() {
  granted = []
  choices.replaceChildren()
  el('#choices').hidden = el('#empty').hidden = true
  granted = await repositories(loginToken)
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
el('#open').onclick = ()=>run(async()=>{
  const name = choices.value
  if (!granted.includes(name)) throw Error('请从授权列表中选择仓库')
  await refresh(github(name,loginToken),name)
})
el('#manual').onsubmit = e=>{
  e.preventDefault()
  run(async()=>{
    const name = repo.value.trim()
    const secret = token.value.trim()
    token.value = ''
    await refresh(github(name,secret),name)
  })
}
el('#leave').onclick = el('#disconnect').onclick = ()=>location.replace(location.pathname)
window.addEventListener('pagehide',()=>{
  clearLogin()
  message.value = feedback.value = ''
  draft.clear()
  reader.hidden = el('#session').hidden = status.hidden = true
})
window.addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })
if (callback.has('code') || callback.has('error') || callback.has('state')) run(async()=>{
  const session = await finishSignIn(callback)
  loginToken = session.token
  el<HTMLAnchorElement>('#install').href = session.install
  el('#start').hidden = true
  picker.hidden = false
  await discover()
})
