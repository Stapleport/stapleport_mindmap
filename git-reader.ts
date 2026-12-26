import {github,repositories} from './git-client.ts'
import {finishSignIn,signIn} from './git-login.ts'
import {compare,parseRequest,project,requestFor,review,type Decision,type Project,type Request} from './git-review.ts'
import {item,root,pathOf,type Board,type Item} from './src/core/board/desk-data.ts'
import {keyOf} from './src/core/board/workspace.ts'
import {el} from './src/shared/ui/ui.ts'
import {readerMap} from './src/mod/reading/library.ts'
import {focusLayout} from './src/mod/reading/canvas/focus.ts'
import {canvas,interact,measure,paint,type View} from './src/mod/reading/canvas/paint.ts'
import './src/mod/reading/canvas/graph.css'

const callback = new URLSearchParams(location.search)
if (location.search || location.hash) history.replaceState(null,'',location.pathname)
const repo = el<HTMLInputElement>('#repo'), token = el<HTMLInputElement>('#token')
const picker = el('#picker'), choices = el<HTMLSelectElement>('#repositories')
const maps = el<HTMLSelectElement>('#maps'), query = el<HTMLInputElement>('#query')
const message = el<HTMLTextAreaElement>('#message'), feedback = el<HTMLTextAreaElement>('#feedback')
const reader = el('#reader'), panel = el('#panel'), status = el('#status')
const requests = el('#requests'), reviewBox = el('#review'), outline = el('#outline')
const view:View = {zoom:1,x:0,y:0,focus:'',expanded:new Set(),folded:new Set(),level:3,mode:'dynamic'}
let api:ReturnType<typeof github>, main:Project, board:Board, node:Item, book:ReturnType<typeof readerMap>
let issues:Awaited<ReturnType<typeof api.issues>> = []
let candidate:{number:number,request:Request,diff:ReturnType<typeof compare>}|undefined
let busy = false
let granted:string[] = [], loginToken = '', repository = ''
const draft = new Map<string,string>()
const draftKey = ()=>JSON.stringify([main.sha,keyOf(board),node.id])
message.oninput = ()=>draft.set(draftKey(),message.value)

function button(title:string,action:()=>void) {
  const b = document.createElement('button')
  b.textContent = title
  b.onclick = action
  return b
}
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
  busy = reader.inert = el('#login').inert = true
  el('#sync').inert = true
  notify('正在连接 GitHub…')
  task().catch(e=>notify(e instanceof Error?e.message:'请求失败',true)).finally(()=>{
    busy = reader.inert = el('#login').inert = el('#sync').inert = false
  })
}
function draw() {
  if (!book || !canvas.clientWidth) return
  const focus = book.index.get(node.id)!
  const boxes = focusLayout({...view,focus,width:canvas.clientWidth/view.zoom,
    height:canvas.clientHeight/view.zoom,spacing:10,measure})
  paint(boxes,view,focus,undefined,new Set(),false)
  el('#reset').textContent = Math.round(view.zoom*100)+'%'
}
function zoom(step:number) {
  view.zoom = step ? Math.min(2,Math.max(.35,view.zoom+step*.1)) : 1
  view.x = view.y = 0
  draw()
}
interact((box,toggle)=>{
  if (busy) return
  const id = box.node.id
  if (toggle) {
    if (!view.expanded.delete(id)) {view.expanded.add(id);view.folded.delete(id)}
    else view.folded.add(id)
    draw()
  } else select(board,box.hidden?.[0]?.id ?? id)
},(x,y)=>{view.x+=x;view.y+=y;draw()},zoom)
new ResizeObserver(draw).observe(canvas)
el('#reset').onclick = ()=>zoom(0)
el('#less').onclick = ()=>zoom(-1)
el('#more').onclick = ()=>zoom(1)

function list() {
  const words = query.value.trim().toLowerCase().split(/\s+/)
  outline.replaceChildren()
  for (const entry of book.entries) {
    if (!words.every(word=>entry.terms.includes(word))) continue
    const b = button(entry.node.name,()=>select(board,entry.node.id))
    b.title = entry.path
    b.style.paddingLeft = 10+Math.min(entry.node.depth,7)*12+'px'
    if (entry.node.id===node.id) b.setAttribute('aria-current','true')
    outline.append(b)
  }
  if (!outline.childElementCount) outline.append(paragraph('没有匹配的节点'))
}
query.oninput = list
maps.onchange = ()=>select(main.boards.get(maps.value)!)
function select(target:Board,id?:string) {
  if (board!==target) {
    query.value = ''
    board = target
    maps.value = keyOf(board)
    book = readerMap(board)
    view.folded.clear()
    view.expanded.clear()
  }
  node = id && item(board,id) || root(board)
  view.focus = node.id
  view.x = view.y = 0
  message.value = draft.get(draftKey()) ?? ''
  el('#title').textContent = node.label
  const pending = main.data.maps.find(m=>m.id===keyOf(board))?.pending?.includes(node.id)
  el('#mode').textContent = node.locked?'已锁定 · 仅讨论':pending?'待审 · 仅讨论':'只读 · 节点详情'
  const details = el('#details')
  details.replaceChildren(paragraph(pathOf(board,node).map(n=>n.label).join(' / ')))
  for (const note of node.notes ?? []) details.append(paragraph(note))
  for (const f of node.files ?? []) details.append(paragraph([f.file,f.symbol].filter(Boolean).join(' · ')))
  for (const link of node.links ?? []) {
    const dest = main.boards.get(link.map)!
    details.append(button('↗ '+root(dest).label,()=>select(dest,link.target)))
  }
  for (const link of book.index.get(node.id)!.links ?? []) {
    const entry = button('关联 · '+item(board,link.id)!.label,()=>select(board,link.id))
    entry.title = link.why
    details.append(entry)
  }
  panel.scrollTop = 0
  draw()
  list()
  const current = outline.querySelector<HTMLElement>('[aria-current]')
  if (current) outline.scrollTop = current.offsetTop-outline.clientHeight/2
  renderIssues()
}

function renderIssues() {
  requests.replaceChildren()
  reviewBox.hidden = true
  candidate = undefined
  feedback.value = ''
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
      const preview = button('查看提案',()=>run(async()=>{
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
  const target = snapshot.boards.get(maps.value) ?? snapshot.boards.get(snapshot.data.root)!
  const id = maps.value===keyOf(target) ? node?.id : undefined
  main = snapshot
  api = client
  repository = name
  clearLogin()
  issues = []
  el('#welcome').hidden = el('#back').hidden = true
  reader.hidden = el('#session').hidden = status.hidden = false
  maps.replaceChildren(...Array.from(main.boards,([key,b])=>new Option(root(b).label,key)))
  el('#total').textContent = main.boards.size+' 张'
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
