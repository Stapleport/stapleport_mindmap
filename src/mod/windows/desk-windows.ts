import { item, type Board } from '../../core/board/desk-data.ts'
import type { windowState } from './desk-sync.ts'
import { connections, mapTitles } from '../../core/project/v2-project.ts'
import { mapReading } from '../reading/guide/reading.ts'
import { read } from '../../core/board/desk-store.ts'
import { defaultView, separate, modes, panes, role, type State } from './window-layout.ts'
import { action, caption, hint, part, row } from '../../shared/ui/controls.ts'
import { modal, open, notice } from '../../shared/ui/dialog.ts'

type Sync = ReturnType<typeof windowState>
export function windowOptions(board:Board,sync:Sync,change:(locate:boolean)=>void) {
  const {state} = sync
  const project = board.id==='v2'
  const roles = [['graph','脑图'],['evidence',project?'工程':'依据'],['talk','讨论'],['audit','AI 审计'],['review','审阅'],['history','记录']]
  if (project) roles.unshift(['studio','工作台'],['needs','需求目录'],['files','工程目录'])
  if (mapReading(board.id)) roles.push(['questions','按问题看'])
  function use(view:State,full = true) {
    if (view.board && view.board!==board.id) return sync.switchTo({...view,pane:full?'full':view.pane})
    const {selected,tab,mode,pane,view:camera} = structuredClone(view)
    Object.assign(state,{selected,tab,surface:view.surface,file:view.file,folder:view.folder,question:view.question,mode,pane:full?'full':pane,view:camera})
    modal.close()
    change(false)
  }
  function split(tab:string) {
    if (tab==='studio' || tab==='needs' || tab==='files') {
      modal.close()
      const target = separate(state,'full','evidence')
      target.surface = tab
      target.width = tab==='studio'?1500:1060
      if (tab==='studio') target.tab = 'audit'
      if (!sync.launch(target,false)) {
        use(target)
        notice('浏览器拦截了新窗口，已在本页打开')
      }
      return
    }
    if (tab==='questions') {
      modal.close()
      const target = {...separate(state,'graph'),question:state.question || 'home'}
      if (!sync.launch(target,false)) {
        use(target,false)
        notice('浏览器拦截了新窗口，已在本页打开')
      }
      return
    }
    const graph = tab==='graph'
    modal.close()
    if (!sync.split(graph?'graph':'inspector',graph?state.tab:tab)) {
      state.question = ''
      use({...state,surface:graph?'map':state.surface,tab:graph?state.tab:tab})
      notice('浏览器拦截了新窗口，已在本页打开')
    }
  }
  function shortcuts() {
    return roles.map(([id,label])=>action(label+' ↗',()=>split(id!),'flat'))
  }
  const title = (id?:string) => id && Object.hasOwn(mapTitles,id) ? mapTitles[id as keyof typeof mapTitles] : '本图'
  async function related() {
    const links = connections(board.id,state.selected)
    const parts = await Promise.all(links.map(async d=>{
      const dest = await read(d.board)
      const label = item(dest,d.selected)?.label
      const view = separate({...state,...d,view:defaultView()},d.board==='v2'?'full':'graph',d.board==='v2'?'evidence':'review')
      if (!label) return hint(title(d.board)+' · 关联节点已撤销')
      return row(action(title(d.board)+' · '+label,()=>use(view,false),'card grow'),action('另开跟随 ↗',()=>{
        if (sync.launch(view,false)) modal.close()
        else { notice('浏览器拦截了新窗口，已在本页打开'); use(view,false) }
      },'flat'))
    }))
    open('关联图 · '+item(board,state.selected)?.label,hint('点标题在本页定位，另开跟随可并排对照。没有对应节点时，另一窗保留原位。'),...parts)
  }
  function show() {
    const count = caption('')
    const pick = (key:'pane'|'mode',value:string,label:string) => action(label,()=>{
      state[key] = value
      if (key==='pane') {
        state.question = ''
        if (value==='graph') state.surface = 'map'
      }
      modal.close()
      change(true)
    },state[key]===value?'primary':'soft')
    const save = action('保存窗口组合',()=>{ sync.remember(); show() },'primary')
    save.disabled = true
    const live = part('div','','cards')
    const controls = [
      caption('当前窗口 · '+role(state,project)),
      row(...Object.entries(panes).map(([value,label])=>pick('pane',value,label))),
      row(...modes.map(m=>pick('mode',m,m))),
      hint('跟随会同步选中节点。固定只发送选择，独立只在本窗浏览。保存的内容在同一浏览器共享。'),
      caption('另开窗口'),row(...shortcuts()),count,live,
      save,
      hint('按当前节点保存组合，包含各窗位置、栏目、焦点和缩放。同一节点再次保存会更新组合。')
    ]
    const describe = (s:State) => title(s.board ?? board.id)+' · '+role(s,s.board==='v2')+' · '+s.mode+' · '+
      (s.board && s.board!==board.id ? s.label ?? s.selected : item(board,s.selected)?.label ?? '节点已撤销')
    for (const group of sync.groups()) {
      const [first,...rest] = group
      if (!first) continue
      controls.push(caption((item(board,first.selected)?.label ?? '旧组合')+' · '+group.length+' 窗'),
        action('恢复组合',()=>{
          const blocked = sync.restore(rest)
          use(first,!!blocked.length)
          if (blocked.length) notice('部分窗口被拦截。可在分窗菜单中逐个打开或在本页切换。')
        },'soft'))
      for (const s of group) {
        controls.push(row(action(describe(s),()=>use(s),'card grow'),
          action('另开 ↗',()=>{ if (!sync.launch(s)) use(s) },'flat')))
      }
      controls.push(hint('点窗口名称可在本页恢复。浏览器可能限制弹窗和位置。'))
    }
    const previous = sync.previous().filter(s=>item(board,s.selected))
    if (previous.length) {
      const old = part('details')
      old.append(part('summary','其他视图 · '+previous.length), ...previous.map(s=>action(describe(s),()=>use(s),'card')))
      controls.push(old)
    }
    open('窗口布局',...controls)
    sync.scan(n=>{
      count.textContent = '已连接 '+n+' 窗 · '+title(board.id)
      live.replaceChildren(...sync.windows().map(v=>hint(describe(v))))
    })
    // Allow other windows to answer the presence request before overwriting a layout.
    setTimeout(()=>{ save.disabled = false },300)
  }
  return {show,related,split}
}
