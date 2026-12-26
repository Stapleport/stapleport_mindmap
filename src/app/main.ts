import { connect, remote, ssh } from '../core/board/remote.ts'
import 'virtual:mindmap-tabs.css'
import './workspace.css'
import '../mod/reading/canvas/graph.css'
import './desk.css'
import '../mod/decisions/confirmation.css'
import '../mod/audit/audit.css'
import '../mod/engineering/v2.css'
import '../mod/engineering/studio.css'
import { el, initIcons } from '../shared/ui/ui.ts'
import { start } from './desk.ts'
import { boardId } from '../mod/windows/desk-sync.ts'
import { visit } from '../shared/ui/navigation.ts'
import { browserHome, isExample } from '../core/board/workspace.ts'
import { openBrowserBoard, list } from '../core/board/desk-store.ts'
import { action, text } from '../shared/ui/controls.ts'
import { library } from '../mod/delivery/desk-dialogs.ts'
import { modal, open } from '../shared/ui/dialog.ts'
import { defaultView } from '../mod/windows/window-layout.ts'
import { graph } from '../mod/reading/desk-map.ts'
import { scenarios } from '../mod/reading/sample.ts'
import { conflictRule, traceParams } from '../core/project/rules.ts'
import { mountTheme } from '../shared/ui/theme.ts'
import { openMap } from '../mod/reading/library.ts'

initIcons()
mountTheme(el('header'))
el('#close').onclick = () => modal.close()
const id = boardId()
async function startRemote(code?:string) {
  try {
    const info=await connect(code)
    const all=await list()
    const current=all.find(b=>b.id===id) ?? all.find(b=>b.id===info.root)!
    modal.close()
    el('#close').hidden=false
    document.body.dataset.mode='remote'
    el('#workbenchMode').textContent=ssh?'SSH · 已连接':'本机服务 · 已连接'
    start(current,all)
  } catch (e) {
    if (ssh) {
      el('#workbenchMode').textContent='SSH · 打开失败'
      open('无法读取远端工程',text('请关闭窗口并重新连接。'))
      return
    }
    const input=document.createElement('input')
    input.type='password'
    input.placeholder='工程连接码'
    input.autocomplete='off'
    input.setAttribute('aria-label','工程连接码')
    const submit=action('连接工程',()=>{submit.disabled=true;void startRemote(input.value.trim())},'primary')
    input.onkeydown=event=>{if (event.key==='Enter') submit.click()}
    el('#close').hidden=true
    modal.oncancel=event=>event.preventDefault()
    const port=document.querySelector<HTMLMetaElement>('meta[name="mindmap-service"]')!.content
    const message=e instanceof Error?e.message:String(e)
    open('连接工程主机',text('在工程主机的 V2 目录运行 node server/web.mjs code '+port+' 获取连接码。此标签页会暂存连接码。'),
      input,submit,...(message==='请先连接工程主机'?[]:[text(message)]))
    input.focus()
  }
}
if (import.meta.env.MODE==='host' && !remote) {
  throw Error('工程工作台仅可由桌面 SSH 或已启用的本机服务打开')
}
if (import.meta.env.MODE==='host') {
  el('#workbenchMode').textContent='等待连接工程主机'
  void startRemote()
} else {
  document.body.dataset.mode='local'
  const examples = el('#examples')
  examples.hidden=false
  const sample = isExample(id) || id==='small' || id==='large'
  examples.textContent = sample ? '返回我的工程' : '示例工程'
  examples.onclick = () => sample ? location.assign('./desk.html') : visit('home')
  if (id==='small' || id==='large') startDemo(id)
  else openBrowserBoard(id).then(({current,all})=>start(current,all))
    .catch(e => open('无法打开本机脑图', text(String(e)), action('打开本机总图', () => visit(browserHome), 'primary')))
}
function startDemo(id:'small'|'large') {
  document.body.dataset.demo = 'true'
  document.body.dataset.pane = 'graph'
  const board = {id,items:[],question:'',log:[],revision:0}
  const view = defaultView()
  const rule = new URLSearchParams(location.search).get('rule')
  const demo = openMap(id)
  let selected = rule ? demo.entries.find(e=>e.node.ruleId===rule)?.node.id ?? demo.start : demo.start
  const map = graph(()=>board,()=>selected,()=>view,next=>{selected=next; map.locate()},()=>{},{
    book:demo, start:demo.start, scenarios, initial:rule ? 1 : 0,
    trace(node) {
      const trace = el<HTMLAnchorElement>('#trace')
      trace.href = './trace.html?' + traceParams(node.ruleId ?? conflictRule, new URLSearchParams(location.search))
      trace.title = node.ruleId ? '查看规则 · ' + node.name : '查看双窗冲突样本'
    }
  })
  el('#library span').textContent = id==='small'?'小图演练':'大图演练'
  el('#library').onclick = () => library(board)
  map.render()
}
