import 'virtual:mindmap-tabs.css'
import './workspace.css'
import '../mod/reading/canvas/graph.css'
import './desk.css'
import '../mod/decisions/confirmation.css'
import '../mod/audit/audit.css'
import '../mod/engineering/v2.css'
import '../mod/engineering/studio.css'
import { el } from '../shared/ui/ui.ts'
import type { State } from '../mod/windows/window-layout.ts'

export function panelControls(state:State,render:()=>void,save:()=>void) {
  el('#drawer').onclick = () => {
    state.pane = state.pane==='full'?'graph':'full'
    render()
  }
  const divider = el('#divider')
  const sizePanel = (width:number) => {
    state.view.panel = Math.max(328,Math.min(innerWidth-320,width))
    document.documentElement.style.setProperty('--panel',state.view.panel+'px')
  }
  divider.ondblclick = ()=>{ state.view.panel = 0; render(); save() }
  divider.onpointerdown = e=>divider.setPointerCapture(e.pointerId)
  divider.onpointermove = e=>{if (divider.hasPointerCapture(e.pointerId)) sizePanel(innerWidth-e.clientX)}
  divider.onlostpointercapture = save
  divider.onkeydown = e=>{
    if (e.key!=='ArrowLeft' && e.key!=='ArrowRight') return
    e.stopPropagation()
    sizePanel(el('#panel').clientWidth+(e.key==='ArrowLeft'?24:-24))
    save()
  }
}
