import { connect, remote } from '../core/board/remote.ts'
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
import { read, list } from '../core/board/desk-store.ts'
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
    start(current,all)
  } catch (e) {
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
if (remote) {
  void startRemote()
} else if (id === 'small' || id === 'large') {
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
} else {
  Promise.all([read(id),list()]).then(([b,all])=>start(b,all)).catch(e => open('无法打开本机脑图', text(String(e)), action('返回协作示例', () => visit('agreement'), 'primary')))
}
