import { archives, item, pathOf, type Branch, type Entry } from '../../core/board/desk-data.ts'
import { undoable } from '../../core/board/desk-store.ts'
import { el } from '../../shared/ui/ui.ts'
import { action, caption, heading, hint, part, text, type Controls } from '../../shared/ui/controls.ts'

function snapshotTree(branch:Branch) {
  const details = document.createElement('details')
  details.className = 'record-tree'
  details.append(part('summary','当时的分支 · '+branch.nodes.length+' 个节点'))
  const parents = new Map<string,HTMLElement>()
  for (const n of branch.nodes) {
    const line = part('div',n.label)
    if (n.proposal) line.append(hint('建议 · '+n.proposal.text))
    for (const note of n.notes ?? []) line.append(hint('备注 · '+note))
    const parent = parents.get(n.parent ?? '') ?? details
    parent.append(line)
    parents.set(n.id,line)
  }
  return details
}

export function history(a:Controls,writer:(id:string)=>Controls['write'],showArchive?:number) {
  const {board} = a
  const panel = el('#detail')
  const parked = new Set(archives(board).map(e=>e.revision))
  const undone = new Set(board.log.map(e=>e.undo))
  const latest = undoable(board)
  const grants = Object.keys(localStorage).filter(k=>k.startsWith('mindmap.desk.grant.'+board.id+'.'))
    .map(k=>JSON.parse(localStorage.getItem(k)!)).sort((x,y)=>y.time-x.time)
  const byVersion = new Map(board.log.map(e=>[e.revision,e]))
  function category(e:Entry) {
    if (e.undo || undone.has(e.revision)) return '撤销'
    if (e.action==='归档') return parked.has(e.revision)?'已归档':'已恢复'
    if (e.action==='恢复归档') return '已恢复'
    if (e.action==='分层拒绝' || e.action==='驳回') return '已拒绝'
    if (e.action==='讨论') return '备注'
    if (e.action==='暂缓' || e.action==='提案' || e.action==='验收') return e.action
    if (e.report || e.action==='依据') return '依据与报告'
    return '改图'
  }
  const groups = new Map<string,Entry[]>([['改图',[]],['已拒绝',[]],['已归档',[]]])
  for (const e of [...board.log].reverse()) {
    const key = category(e)
    if (key==='已恢复' && e.action==='归档') continue
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key)!.push(e)
  }
  if (grants.length) groups.set('委托',[])
  const tabs = part('div','','record-tabs')
  const list = part('div','','record-list')
  const search = document.createElement('input')
  search.type='search'
  search.placeholder='在此分类查节点、路径或理由'
  search.setAttribute('aria-label',search.placeholder)
  panel.append(heading('这张图的记录'),hint('第 '+board.revision+' 版 · 仅保存在当前浏览器'),tabs,search,list)
  const last = board.log.at(-1)
  let active = showArchive?'已归档':last?category(last):grants.length?'委托':'改图'
  for (const [key,entries] of groups) {
    const tab = action(key+' '+(key==='委托'?grants.length:entries.length),()=>{
      active=key
      search.value=''
      draw()
    })
    tab.dataset.category=key
    tabs.append(tab)
  }
  function card(e:Entry) {
    const group = part('div', '', 'entry')
    const before = e.before[0], after = e.after[0]
    const label = e.action==='讨论'?'备注':e.action==='驳回'?'拒绝':e.action
    group.append(caption('v' + e.revision + ' · ' + e.actor + ' · ' + label + (e.undo ? ' v' + e.undo : '')), hint(new Date(e.time).toLocaleString('zh-CN')))
    const origin = e.archive ? byVersion.get(e.archive) : undefined
    const branch = e.branch ?? origin?.branch
    if (origin) group.append(hint('源自 v'+origin.revision+' 归档 '+origin.reason))
    const current = item(board,e.focus)
    if (branch) {
      group.append(part('strong',branch.nodes[0]!.label),
        hint('原路径 · '+[...branch.path,branch.nodes[0]!].map(n=>n.label).join(' › ')))
    } else if ((e.action==='分层拒绝' || e.action==='驳回') && current) {
      group.append(hint('旧记录 · 当前路径 '+pathOf(board,current).map(n=>n.label).join(' › ')))
    }
    if (before && before.label !== after?.label) group.append(part('del', before.label))
    if (after && !branch) group.append(part('strong', after.label))
    if (e.batch) {
      const {plan,pick} = e.batch
      if (e.action==='分层拒绝') {
        group.append(part('strong',plan.title+' · 已拒绝 '+pick.length+' 项'),hint('保留原图'))
        for (const i of pick) group.append(text(i ? (plan.extras[i-1]!.step?'第 '+plan.extras[i-1]!.step+' 步 · ':'')+plan.extras[i-1]!.text :
          [plan.label && '改名为「'+plan.label+'」',plan.steps.join(' → ')].filter(Boolean).join(' · ')))
      } else {
        group.append(hint(plan.title+' · '+pick.length+' 项 / '+e.after.length+' 个节点'))
        for (const extra of e.after.slice(1)) group.append(text('＋ '+extra.label))
      }
    }
    if (after?.proposal && ['提案','暂缓','驳回'].includes(e.action)) group.append(text('建议 · ' + after.proposal.text))
    if (e.reason) group.append(text(e.reason))
    const basis = after?.evidence?.path || after?.proposal?.basis
    if (basis) group.append(hint(basis))
    if (undone.has(e.revision)) group.append(hint('该操作已撤销'))
    if (branch) group.append(snapshotTree(branch))
    if (parked.has(e.revision) && branch) {
      const parent = item(board,branch.nodes[0]!.parent!)
      if (parent) {
        const write = writer(e.focus)
        group.append(action('恢复到原位',()=>write({action:'恢复归档',revision:e.revision}),'soft'))
      } else group.append(hint('请先恢复上级分支「'+branch.path.at(-1)?.label+'」'))
    } else {
      const target = item(board,after?.id ?? e.focus)
      if (target) group.append(action('定位节点',()=>a.pick(target.id),'flat','aim'))
    }
    if (latest===e) group.append(action('撤销上次操作',a.undo,'flat','back'))
    return group
  }
  function draw() {
    for (const button of tabs.querySelectorAll('button')) button.setAttribute('aria-pressed',String(active===button.dataset.category))
    const q = search.value.trim().toLowerCase()
    list.replaceChildren()
    if (active==='委托') {
      for (const g of grants) if ((g.label+g.action).toLowerCase().includes(q))
        list.append(text(g.action+' · '+g.label),hint('v'+g.revision+' · '+new Date(g.time).toLocaleString('zh-CN')))
    } else for (const e of groups.get(active)!) {
      if (q && !JSON.stringify([e.branch,e.archive && byVersion.get(e.archive),e.before,e.after,e.reason,e.batch,e.action]).toLowerCase().includes(q)) continue
      const node = card(e)
      if (showArchive===e.revision) list.prepend(node)
      else list.append(node)
    }
    if (!list.childElementCount) list.append(hint(q?'没有匹配的记录':active==='已归档'?'选中分支，点画布下方的「归档」。可在这里恢复到原位。':'此分类暂无记录'))
  }
  search.oninput=draw
  draw()
}
