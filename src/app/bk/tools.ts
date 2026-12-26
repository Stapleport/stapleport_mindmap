import { el, initIcons } from '../../shared/ui/ui.ts'
import { action, caption, heading, part, text, type Controls } from '../../shared/ui/controls.ts'
import { open, fail } from '../../shared/ui/dialog.ts'
import { pending } from '../../core/board/desk-data.ts'
import { windowOptions } from '../../mod/windows/desk-windows.ts'
import { audit } from '../../mod/audit/desk-audit.ts'
import { projectNode, projectPanel } from '../../mod/engineering/v2-panel.ts'
import { evidence } from '../../mod/engineering/trace/desk-source.ts'
import type { columns } from '../../mod/engineering/v2-columns.ts'
import type { State } from '../../mod/windows/window-layout.ts'

export function mountTools(windows:()=>ReturnType<typeof windowOptions>,state:State) {
  el('#drawer').insertAdjacentHTML('beforebegin','<button id="windows" title="分窗与联动"><i data-icon="stack"></i><span>分窗</span></button>')
  el('[data-tab=history]').insertAdjacentHTML('beforebegin',`<button data-tab="evidence">依据</button>
<button data-tab="audit">AI 审计</button>
<button data-tab="talk">讨论</button>`)
  el('#tabs').insertAdjacentHTML('beforeend','<button id="split" title="单独打开此栏" aria-label="单独打开此栏"><i data-icon="jump"></i></button>')
  el('#exception').insertAdjacentHTML('afterend','<button id="inspect">工程详情</button>')
  initIcons()
  el('#windows').onclick = () => windows().show()
  el('#split').onclick = () => windows().split(state.tab)
  el('#connections').onclick = () => windows().related().catch(fail)
}
export function toolLabels(state:State,project:boolean,id:string) {
  if (project) el('[data-tab=evidence]').textContent = projectNode(id) ? '工程' : '依据'
  el('#windows span').textContent = state.mode === '跟随' ? '分窗' : state.mode
}
export function renderTool(a:Controls,state:State,explorer:ReturnType<typeof columns>|undefined,
    runAudit:()=>void,exception:()=>void,note:()=>void) {
  const {n,agent}=a
  const detail = el('#detail')
  if (state.tab==='audit') audit(a)
  else if (state.tab==='evidence' && explorer && (projectNode(n.id)||explorer.file))
    projectPanel(a,runAudit,state.pane==='inspector',explorer,exception,note)
  else if (state.tab==='evidence') evidence(a,open,fail)
  else if (state.tab==='talk') {
    detail.append(heading(n.label),caption('节点讨论 · '+(n.notes?.length || 0)))
    if (!n.notes?.length) detail.append(text('还有哪里拿不准？把问题记在这个节点上，交给 Agent 时会带上讨论。'))
    for (const note of n.notes ?? []) detail.append(part('div',note,'entry'))
    detail.append(action('留下讨论',note,'primary wide','bubble'))
    if (!n.locked && !pending(n)) detail.append(action('与 Agent 协作',agent,'soft'))
  }
}
