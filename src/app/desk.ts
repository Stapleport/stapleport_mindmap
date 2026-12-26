import { remote, request, source, RemoteError, type Head, ssh } from '../core/board/remote.ts'
import { browserHome, isExample, navigationLabel, projectContext, projectName, projectRoots } from '../core/board/workspace.ts'
import { workspaceView } from '../mod/delivery/workspace-panel.ts'
import { clearScope, rejectSelection, proposalCards, proposalQueue, proposalTools } from '../mod/decisions/confirmation.ts'
import { editing } from '../mod/decisions/editing.ts'
import { columns, previewTrees } from '../mod/engineering/v2-columns.ts'
import { windowOptions } from '../mod/windows/desk-windows.ts'
import { connections, hasBuiltinIndex } from '../core/project/v2-project.ts'
import { role } from '../mod/windows/window-layout.ts'
import { verificationSummary } from '../mod/engineering/v2-panel.ts'
import { reports, viewReport, originalReport } from '../mod/audit/desk-audit.ts'
import { mapReading } from '../mod/reading/guide/reading.ts'
import { questionMap } from '../mod/reading/guide/question-map.ts'
import { mapReview } from '../mod/delivery/map-reviews.ts'
import { el } from '../shared/ui/ui.ts'
import { archives, item, pending, root, uuid, type Board } from '../core/board/desk-data.ts'
import { apply, commit, Conflict, read, list, undoable, type Change, type Request } from '../core/board/desk-store.ts'
import { visit } from '../shared/ui/navigation.ts'
import { windowState } from '../mod/windows/desk-sync.ts'
import { fail, modal, notice, open } from '../shared/ui/dialog.ts'
import { library, share } from '../mod/delivery/desk-dialogs.ts'
import { graph, comparisonCanvas } from '../mod/reading/desk-map.ts'
import { action, caption, cards, heading, hint, part, row, text, type Controls } from '../shared/ui/controls.ts'
import { history } from '../mod/decisions/records.ts'
import { compare, type Preview } from '../mod/decisions/comparison.ts'
import { review } from '../mod/decisions/desk-review.ts'
import { mountTools, renderTool, toolLabels } from './bk/tools.ts'

const bk = import.meta.env.DEV && import.meta.env.MODE==='bk'

const session = uuid()
const entryParams = new URLSearchParams(location.search)
export function start(initial: Board,all:Board[]) {
  let board = initial, busy = false
  let preview: Preview | undefined
  let closeComparison: (()=>void) | undefined
  let showArchive:number|undefined
  const sync = windowState(initial, (id,file) => {
    if (preview || busy || !item(board,id) || document.querySelector('dialog[open]')) return
    if (!host.hidden) {
      const question = reading?.forNode(id)
      if (!question) return
      state.question = question
    }
    if (state.surface==='studio' || state.surface==='files') {
      state.file = file
      state.folder = file?.slice(0,file.lastIndexOf('/')+1)
    }
    state.selected = id
    render(true)
  }, refresh, restored => {
    if (!bk || preview || busy || document.querySelector('dialog[open]')) return
    Object.assign(state,restored)
    host.hidden = true
    render()
  })
  const { state } = sync
  const builtin = hasBuiltinIndex(board)
  if (!bk) {
    state.mode='独立'
    if (state.pane==='inspector') state.pane='full'
    if (entryParams.has('tab')) state.tab=entryParams.get('tab')!
    else if (state.tab!=='history') state.tab='review'
  }
  if (bk && builtin && state.surface==='studio' && state.pane==='full' && !entryParams.has('slot') && !entryParams.has('tab')) state.tab='evidence'
  const map = graph(()=>board,()=>state.selected,()=>state.view,id=>pick(id),()=>{if (!preview) sync.save()},undefined,{
    boards:()=>all,enter:id=>{pick(id); el('#openMap').click()}
  })
  const current = () => item(board, state.selected)!
  const detail = el('#detail')
  const host = el('#reading')
  const resume = el('#resumeReading')
  const data = mapReading(board.id)
  const reading = data && questionMap(host,data,{
    exit:'展开原图', leave:() => leaveReading(),
    locate:id => pick(id),
    select:(title,id) => {
      state.question = title
      if (id && item(board,id)) {
        state.selected = id
        render(true)
        sync.send()
      } else sync.save()
    },
    report:() => originalReport(controls()),
    warning:() => board.revision ? '依据导入时的原图。定位节点会打开本机第 ' + board.revision + ' 版，内容可能有变化。' : ''
  })
  const {editor, agent, undo, queue:editQueue, drafts, reviewConflict, getGrant, revoke} =
    editing({getBoard: () => board, current, session, writer, viewReport, next, summary})
  function queue() {
    if (!preview) {
      editQueue()
      if (builtin) proposalQueue(board,id=>{state.tab='review'; pick(id)})
      return
    }
    const v = preview
    const change = v.request.change
    const title = change.action==='归档'?'确认归档':change.action==='恢复归档'?'确认恢复':'最终确认并更新脑图'
    const submit = action(title,()=>{
      if (preview===v) void save(v.request,v.key)
    },'primary')
    const bar = el('#queue')
    const cancel = change.action==='分层确认'?'返回调整范围':change.action==='归档' || change.action==='恢复归档'?'取消':'返回修改'
    bar.replaceChildren(submit,action(cancel,()=>back(true),'flat'))
    if (change.action==='分层确认') bar.append(action('拒绝所选',()=>rejectSelection(controls(),change.plan,change.pick),'reject'))
    if (change.action==='采纳') bar.append(action('拒绝建议',()=>editor('驳回'),'reject'))
  }
  function back(edit=false) {
    if (busy || !preview) return
    const {request:r,key} = preview
    preview = undefined
    render(true)
    const c = r.change
    if (edit && (c.action==='修改' || c.action==='新增' || c.action==='采纳')) {
      const saved = key && localStorage.getItem(key)
      editor(c.action, saved ? JSON.parse(saved) : {action:c.action,base:r.base,target:r.target,key:key??drafts+uuid(),value:c.text,reason:r.reason})
    }
  }
  function stage(r:Request,key?:string) {
    if (busy || preview) return
    try {
      const draft = apply(board,r)
      modal.close()
      preview={request:r,key,draft}
      render(true)
    } catch(e) {
      if (e instanceof Conflict) reviewConflict(r,key)
      else fail(e)
    }
  }
  function leaveReading() {
    state.question = ''
    host.hidden = true
    if (reading) resume.textContent = reading.resume()
    map.locate()
  }
  resume.hidden = !reading
  resume.onclick = () => { state.question = reading?.title(); render() }
  function pick(id: string, file?:string) {
    if (state.surface==='studio') state.file = file
    if (!item(board,id)) {
      const archived = archives(board).find(e=>e.branch.nodes.some(n=>n.id===id))
      if (!archived) return fail('此节点已不在当前版本')
      modal.close()
      showArchive=archived.revision
      tab('history')
      return notice('对应分支已归档，可在记录中恢复')
    }
    modal.close()
    if (!host.hidden) {
      state.question = ''
      host.hidden = true
      if (reading) resume.textContent = reading.resume()
    }
    state.selected = id
    render(true)
    sync.send()
  }
  function next() {
    const i = board.items.indexOf(current())
    const n = [...board.items.slice(i+1), ...board.items.slice(0,i)].find(pending)
    if (n) pick(n.id)
    else summary()
  }
  function tab(name: string) {
    if (state.pane==='graph') state.pane = 'full'
    state.tab = name
    if (!host.hidden) leaveReading()
    render()
  }
  async function refresh() {
    try {
      all = await list()
      const latest = all.find(b=>b.id===board.id) ?? await read(board.id)
      if (latest.revision > board.revision) {
        const expired = !!preview
        preview=undefined
        board = latest
        reading?.render()
        const top = detail.scrollTop
        render()
        detail.scrollTop = top
        const focus = board.log.at(-1)?.focus
        notice(expired?'其他窗口已保存，预确认已失效。请核对新版并重新预确认。':'第 ' + board.revision + ' 版 · 其他窗口已保存 ' + (focus && item(board,focus)?.label || ''))
      } else if (!preview) render()
    } catch (e) { fail(e) }
  }
  function summary() {
    const waiting = board.items.filter(pending)
    const plans = builtin ? proposalCards(board,id=>{state.tab='review';pick(id)}) : []
    const done = board.items.filter(n => !pending(n) && n.state)
    const saved = reports(board)
    open('回看结果 · 第 ' + board.revision + ' 版', text(board.question),
      ...(plans.length ? [caption('待确认的功能 · '+plans.length), ...plans] : []),
      ...(bk && builtin?verificationSummary(controls()):[]),
      ...(saved.length ? [caption('AI 读文档与审计 · ' + saved.length), ...saved.map(e => action(e.report.summary, () => viewReport(e.report), 'card'))] : []),
      caption((builtin?'待审的单条建议':'还需决定')+' · ' + waiting.length), cards(board, pick, waiting),
      caption('已处理 · ' + done.length), cards(board, pick, done, true),
      hint('其余 ' + (board.items.length - done.length - waiting.length) + ' 个节点没有待审建议。详细改动可在记录中核对。'),
      row(action('查看记录', () => { modal.close(); state.pane = 'full'; tab('history') }, 'soft'), action('导出当前版本', () => share(board), 'primary')))
  }
  async function save(r: Request, key?: string) {
    if (busy) return
    busy = true
    modal.inert = true
    try {
      const latest = await commit(r, session, getGrant)
      if (latest.revision >= board.revision) board = latest
      if (r.change.action==='关联脑图') all=await list()
      if (!host.hidden) leaveReading()
      reading?.render()
      preview=undefined
      if ('plan' in r.change) clearScope(r.change.plan)
      if (key) localStorage.removeItem(key)
      modal.close()
      const c = r.change
      const exception = builtin && c.action==='新增' && c.text.startsWith('例外 · ')
      state.selected = c.action === '新增' && !exception ? c.id : r.target
      const parked = archives(board).find(e=>e.focus===r.target)
      if (parked) {
        state.selected = parked.branch.path.at(-1)?.id ?? root(board).id
        state.file = undefined
        state.tab = 'history'
        state.pane = 'full'
        showArchive = parked.revision
      } else if (exception) state.tab = 'evidence'
      else if (c.action === '存档报告') state.tab = 'audit'
      else if (c.action === '验收') state.tab = 'evidence'
      else if (c.action !== '讨论' && c.action !== '依据') state.tab = 'review'
      render(true)
      sync.publish(board.revision)
      notice((c.action==='归档'?'分支已归档':c.action==='恢复归档'?'已恢复到原位':c.action==='分层拒绝'?'已拒绝 '+c.pick.length+' 项，原图未变':'已保存到'+source)+' · 第 '+board.revision+' 版')
    } catch (e) {
      if (e instanceof Conflict) {
        preview=undefined
        if (board.revision < e.latest.revision) board = e.latest
        reading?.render()
        render()
        reviewConflict(r, key)
      } else fail(e)
    } finally { modal.inert = false; busy = false }
  }
  function writer(target = state.selected, base = board.revision, key?: string) {
    const token = uuid()
    return (change: Change, reason = '') => {
      const r = {target,base,token,board:board.id,change,reason}
      if (['归档','恢复归档','修改','新增','采纳','分层确认'].includes(change.action)) stage(r,key)
      else void save(r,key)
    }
  }
  function controls(): Controls {
    return { board, n:current(), pick, next, agent, edit: () => editor('修改'), write: writer(), decide: name => editor(name), undo, summary, discuss: () => tab('talk') }
  }
  function render(locate = false) {
    if (!bk && state.tab!=='history') state.tab='review'
    if (!item(board,state.selected)) state.selected = root(board).id
    const n = current()
    state.label = n.label
    host.hidden = !reading || !state.question
    if (state.question) reading?.restore(state.question)
    const display = preview ? {...state,pane:'full',surface:'studio' as const} : state
    document.body.dataset.pane = display.pane
    document.body.classList.toggle('preconfirming',!!preview)
    el('#previewBar').hidden=!preview
    el('[data-tab=review]').textContent='确认'
    if (bk) toolLabels(state,builtin,n.id)
    el('#saved').textContent = source+' · 第 ' + board.revision + ' 版'
    const context = projectContext(all,board)
    document.title = [role(state,builtin),root(board).label,n.parent && navigationLabel(n,context.targets),'Stapleport Mindmap'].filter(Boolean).join(' · ')
    const name = projectName(context.top,projectRoots(all))
    const menu = el('#projectMenu')
    menu.textContent = remote ? '工程工作区' : context.library ? '切换工程' : '工程 · '+name+' ▾'
    if (!remote && isExample(board.id)) menu.textContent = '示例工程 ▾'
    menu.title = '工程工作区 · '+name
    el('#library span').textContent = (remote?'脑图 · ':'')+root(board).label
    el('#title').textContent = board.question===root(board).label ? '' : board.question
    el('#kind').textContent = root(board).label
    const example = el('#example')
    example.hidden = !['agreement','conflict'].includes(board.id)
    example.textContent = board.id === 'agreement' ? '看工程示例 →' : '回协作示例 →'
    example.onclick = () => board.id === 'agreement' ? visit('conflict','guard','evidence') : visit('agreement')
    const links = connections(board.id,n.id)
    el('#connections').hidden = !links.length
    el('#connections span').textContent = '关联图 · '+links.length
    el('#drawer').textContent = state.pane==='graph'?'工具':state.pane==='inspector'?'显示脑图':'收起工具'
    el('#drawer').setAttribute('aria-expanded',String(state.pane!=='graph'))
    document.documentElement.style.setProperty('--panel',state.view.panel?state.view.panel+'px':display.surface==='studio'?'clamp(302px,20vw,365px)':builtin && state.surface!=='map'?'clamp(350px,38vw,610px)':'clamp(350px,29vw,436px)')
    for (const id of ['#child','#edit']) el<HTMLButtonElement>(id).disabled = !!n.locked
    el<HTMLButtonElement>('#archive').disabled = !n.parent || !!n.locked
    el<HTMLButtonElement>('#undo').disabled = !undoable(board)
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tab === state.tab))
      button.onclick = () => tab(button.dataset.tab!)
    }
    detail.replaceChildren()
    const a = controls()
    const explorer = columns(a,display,render,{
      pick, save:sync.save, inspect:bk?()=>tab('evidence'):undefined, note:()=>editor('讨论'), exception:()=>editor('新增',undefined,true)
    },context)
    if (explorer?.file) a.file = explorer.file
    if (explorer && state.pane!=='inspector' && (state.surface==='files' || state.surface==='needs')) {
      el('#kind').textContent = state.surface==='files'?'工程目录':'需求目录'
      el('#title').textContent = n.label
      if (bk) el('[data-tab=evidence]').textContent = state.surface==='files'?'工程':'详情'
    }
    el('#examples').inert=el('#library').inert=el('#projectMenu').inert=!!preview
    closeComparison?.()
    closeComparison=undefined
    if (preview) {
      closeComparison=compare(board,preview,comparisonCanvas,(b,marks,choose)=>previewTrees(b,marks,choose,projectContext(all,b)))
    }
    else if (state.tab === 'history') {
      history(a,writer,showArchive)
      showArchive=undefined
    }
    else if (bk && state.tab!=='review') renderTool(a,state,explorer,()=>tab('audit'),()=>editor('新增',undefined,true),()=>editor('讨论'))
    else {
      const hasPlans = builtin && proposalTools(a,explorer?.mark,bk ? ()=>board : undefined)
      if (!remote && board.id===browserHome && !board.revision && !preview) {
        detail.append(caption('开始第一张脑图'),text('给中心节点起个名字，再添加子节点。'),
          action('命名脑图',a.edit,'primary wide'),
          hint('内容只保存在当前浏览器。清除站点数据或更换设备前，请先导出工程包。'))
      } else review(a,bk,hasPlans)
      if (bk && mapReview(board.id)) detail.prepend(action('查看原图审计 →',() => tab('audit'),'soft wide'))
    }
    if (!preview) workspaceView(a,all,state.tab==='review' && host.hidden)
    detail.scrollTop = 0
    queue()
    if (locate) map.locate()
    else map.render()
  }
  window.addEventListener('keydown', e => {
    if (preview && e.key==='Escape' && !document.querySelector('dialog[open]')) {
      e.preventDefault()
      return back()
    }
    if (!host.hidden && !document.querySelector('dialog[open]') && (e.key === 'Backspace' || e.key === 'Escape')) {
      e.preventDefault()
      if (!reading?.back()) leaveReading()
    }
  })
  modal.oncancel = e => { if (busy) e.preventDefault() }
  window.addEventListener('pagehide', revoke)
  if (remote) {
    let checking=false
    const status=el('#saved')
    const check=async()=>{
      if (checking || busy || document.hidden) return
      checking=true
      try {
        const {versions}=await request<Head>('head')
        if (!busy && !modal.open && (versions.length!==all.length || versions.some(([id,rev])=>
          (id===board.id?board:all.find(b=>b.id===id))?.revision!==rev))) await refresh()
        el('#workbenchMode').textContent=ssh?'SSH · 已连接':'本机服务 · 已连接'
        status.textContent=source+' · 第 '+board.revision+' 版'
      } catch (e) {
        el('#workbenchMode').textContent=ssh?'SSH · 已断开':'本机服务 · 已断开'
        status.textContent=e instanceof RemoteError && e.unauthorized?'连接码失效 · 刷新重连':'工程已断开 · 正在重连'
      } finally { checking=false }
    }
    window.setInterval(check,4000)
    window.addEventListener('focus',check)
  }
  window.addEventListener('pageshow', e => { if (e.persisted) { modal.close(); void refresh() } })
  modal.onclose = queue
  window.addEventListener('storage', e => {
    if (e.key?.startsWith(drafts) || (builtin && e.key?.startsWith('mindmap.v2.scope.'))) queue()
  })
  el('#child').onclick = () => editor('新增')
  el('#archive').onclick = () => writer()({action:'归档'})
  el('#edit').onclick = () => editor('修改')
  el('#undo').onclick = undo
  el('#summaryBtn').onclick = summary
  el('#drawer').onclick = () => {
    state.pane = state.pane==='full'?'graph':'full'
    render()
  }
  const divider = el('#divider')
  const sizePanel = (width:number) => {
    state.view.panel = Math.max(328,Math.min(innerWidth-320,width))
    document.documentElement.style.setProperty('--panel',state.view.panel+'px')
  }
  divider.ondblclick = ()=>{ state.view.panel = 0; render(); sync.save() }
  divider.onpointerdown = e=>divider.setPointerCapture(e.pointerId)
  divider.onpointermove = e=>{if (divider.hasPointerCapture(e.pointerId)) sizePanel(innerWidth-e.clientX)}
  divider.onlostpointercapture = sync.save
  divider.onkeydown = e=>{
    if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return
    e.stopPropagation()
    sizePanel(el('#panel').clientWidth+(e.key==='ArrowLeft'?24:-24))
    sync.save()
  }
  el('#library').onclick = () => library(board)
  el('#projectMenu').onclick = () => library(board,true)
  el('#share').onclick = () => share(board)
  if (bk) mountTools(()=>windowOptions(board,sync,render),state)
  else el('#connections').onclick = async ()=>{
    try {
      const from = current()
      const links = await Promise.all(connections(board.id,from.id).map(async d=>{
        const dest = await read(d.board)
        const target = item(dest,d.selected)
        const name = root(dest).label
        return target ? action(name+' · '+target.label,()=>visit(d.board,d.selected),'card') : hint(name+' · 关联节点已撤销')
      }))
      if (from===current()) open('关联图 · '+from.label,hint('在本页打开关联节点。'),...links)
    } catch(e) { fail(e) }
  }
  if (reading && state.pane!=='inspector' && !entryParams.has('slot') &&
      (entryParams.get('view') === 'questions' || (state.surface!=='studio' && !entryParams.has('node') && !entryParams.has('tab') &&
      !entryParams.has('view') && (state.question===undefined || entryParams.has('m')) &&
      !current().parent && state.tab === 'review' && !board.revision))) state.question = 'home'
  render(!state.view.x && !state.view.y)
  if (reading && entryParams.get('report') === 'original' && !current().parent && state.tab === 'audit')
    originalReport(controls())
}
