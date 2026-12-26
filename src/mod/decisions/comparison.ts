import { branchOf, item, pathOf, type Board } from '../../core/board/desk-data.ts'
import { groupName, remaining, sourceHints, type SourceHint } from '../../core/board/preconfirm.ts'
import type { Request } from '../../core/board/desk-store.ts'
import { action, caption, field, heading, hint, part, row, text } from '../../shared/ui/controls.ts'
import { el } from '../../shared/ui/ui.ts'

export type Preview = {request:Request,key?:string,draft:Board}

// Moving a branch leaves its parent visible in both versions.
export function comparisonContext(board:Board,draft:Board,target:string) {
  const before = item(board,target), after = item(draft,target)
  const source = before ?? after!
  const parent = source.parent ?? target
  return {before,after,source,parent}
}

function sourceList(hints:SourceHint[]) {
  if (!hints.length) return hint('暂未关联实际文件或目录。')
  const block = document.createElement('details')
  block.className = 'preview-sources'
  block.open = hints.length<=6
  block.append(part('summary','可能涉及的路径 · '+hints.length))
  const groups = new Map<string,HTMLElement>()
  for (const h of hints) {
    const dir = h.path.slice(0,h.path.lastIndexOf('/')+1)
    let group = groups.get(dir)
    if (!group) {
      group = part('div','','preview-dir')
      group.append(part('code',dir || '项目根目录'))
      groups.set(dir,group)
      block.append(group)
    }
    const line = part('div','','preview-file')
    line.dataset.path = h.path
    line.dataset.impact = h.direct?'direct':'possible'
    line.append(part('span',h.direct?'● 关联':'◇ 可能'),part('code',h.path.slice(dir.length) || '仅定位到目录'))
    line.append(hint(h.reason))
    group.append(line)
  }
  return block
}

type Locate = (id:string,file?:string)=>void
type Draw = (spaces:HTMLElement[],id:string,width:number,choose:Locate)=>void
type Trees = (board:Board,marks:SourceHint[],choose:Locate)=>Locate

export function compare(board:Board,{request,draft}:Preview,canvas:(board:Board,draft:Board,target:string)=>Draw,trees:Trees) {
  const {change} = request
  const target = change.action==='新增'?change.id:request.target
  const draw = canvas(board,draft,target)
  const {before,after,source} = comparisonContext(board,draft,request.target)
  const moving = !before || !after
  const entry = draft.log.at(-1)!
  const affected = moving ? branchOf(before?board:draft,source).nodes : entry.after
  const panels = el('#previewBar'), panel = el('#detail')
  const union = after ? draft : board
  const paths = change.action==='分层确认' ? sourceHints(board,[source],change)
    : sourceHints(union,affected)
  const panes:HTMLElement[] = [], spaces:HTMLElement[] = []
  const title = part('div','','compare-path')
  const maps = part('div','','split-maps')
  const reset = action('回到改动',()=>locate(target),'flat')
  const tools = row(title,reset)
  panels.replaceChildren(tools,maps)
  for (const left of [true,false]) {
    const region = part('section','','map-side')
    const name = left?'当前图 · 第 '+board.revision+' 版':!after?'归档后':!before?'恢复后':'采纳后'
    region.setAttribute('aria-label',name)
    const scroll = part('div','','map-scroll')
    scroll.tabIndex=0
    panes.push(scroll)
    const space = part('div','','map-space')
    spaces.push(space)
    const header = part('div','','map-heading')
    header.append(part('strong',name),hint(left?'已生效':'预览 · 未保存'))
    region.append(header,scroll)
    maps.append(region)
    scroll.append(space)
    scroll.onscroll = ()=>{
      for (const p of panes) if (p!==scroll && (p.scrollTop!==scroll.scrollTop || p.scrollLeft!==scroll.scrollLeft)) {
        p.scrollTo(scroll.scrollLeft,scroll.scrollTop)
      }
    }
  }
  let zoom = 1, current = target, automatic = true
  const fit = action('适应',()=>scale(),'flat')
  fit.title='两图适应窗口'
  const select = trees(union,paths,locate)
  function scale(value?:number) {
    const width = Math.min(...panes.map(p=>p.clientWidth))
    if (!width) return
    automatic = value === undefined
    zoom = Math.max(.55,Math.min(1.6,value ?? Math.min(1,width/(width>=480?570:360))))
    const logical = Math.max(310,Math.floor(width/Math.min(1,zoom)))
    for (const space of spaces) space.style.zoom=String(zoom)
    draw(spaces,current,logical,locate)
    if (automatic) {
      // Include indentation beyond the nominal column widths on both sides.
      const content = Math.max(...spaces.map(space=>parseFloat(space.style.width)))
      zoom = Math.max(.55, Math.min(zoom, width/content))
      for (const space of spaces) space.style.zoom=String(zoom)
    }
    fit.textContent=Math.round(zoom*100)+'%'
    // Follow the actual change, even when the other pane only has its parent.
    const node = [...maps.querySelectorAll<HTMLElement>('.pointed')].find(n=>n.dataset.node===current)
    node?.scrollIntoView({block:'nearest',inline:'nearest'})
  }
  function locate(id:string,file?:string) {
    current=id
    const path=pathOf(union,item(union,id)!)
    title.replaceChildren()
    for (const n of path) {
      if (n.parent) title.append(part('span','›'))
      const link=action(n.label,()=>locate(n.id),'flat')
      link.title=n.label
      link.dataset.crumb=n.id
      title.append(link)
    }
    reset.hidden=id===target
    title.scrollLeft=title.scrollWidth
    select(id,file)
    scale(automatic ? undefined : zoom)
  }
  tools.append(action('−',()=>scale(zoom-.1)),fit,action('＋',()=>scale(zoom+.1)))
  const observer = new ResizeObserver(()=>scale())
  observer.observe(maps)
  locate(target)

  panel.append(caption(moving?'核对分支范围':'2 / 2　核对改图效果'),heading(change.action==='分层确认'?change.plan.title:source.label))
  if (change.action==='归档') {
    panel.append(hint('整支移出当前图，保留路径、备注与全部下级。可从「记录 → 已归档」恢复。'))
    const reason = field('归档理由（可选）','',2)
    reason.maxLength=800
    reason.oninput=()=>{request.reason=reason.value}
    panel.append(reason)
  } else if (entry.reason) panel.append(hint(entry.reason))
  if (paths.length) panel.append(sourceList(paths))
  const label = !before?'恢复':!after?'归档':'变动'
  panel.append(caption('本次'+label+' · '+affected.length+' 个节点'))
  if (before && before.label!==after?.label)
    panel.append(part('div',after?'左图红框划线为将替换的原文。':'左图红框划线为将归档的节点。','diff-key'))
  if (after) panel.append(hint('右图绿色标出'+(!before?'恢复的分支。':'新增或改写的内容。')))
  for (const n of affected) {
    const old = item(board,n.id)
    const card = action('',()=>locate(n.id),'delta')
    if (old) card.append(part('del',old.label))
    else if (!moving && n.parent) card.append(hint('挂在「'+item(draft,n.parent)!.label+'」下'))
    if (after) card.append(part('strong',(old?'改为　':'＋ ')+n.label))
    panel.append(card)
  }
  if (change.action==='分层确认') {
    const left = remaining(draft,change.plan)
    if (left.length) panel.append(caption('留待下次'),...left.map(i=>hint(groupName(change.plan,i))))
  }
  panel.append(text('仅更新本机脑图，实际代码保持不变。'))
  return ()=>{observer.disconnect(); panels.replaceChildren()}
}
