import { el } from '../../shared/ui/ui.ts'
import { modeTitle, type Task } from '../../core/audit/audit.ts'
import { demo } from './audit-example.ts'
import { coverage, reportText, type Report } from '../../core/audit/audit-report.ts'
import { keep, recall, taskList, ticket } from './audit-files.ts'
import { loadReview, mapReview } from '../delivery/map-reviews.ts'
import { type Board, type Entry } from '../../core/board/desk-data.ts'
import { download, fail, open } from '../../shared/ui/dialog.ts'
import { action, caption, heading, hint, part, row, text, type Controls } from '../../shared/ui/controls.ts'
import { browse, safe, setup, workspace, type Work } from './desk-task.ts'
import { reportReading } from '../reading/guide/reading.ts'
import { questionMap } from '../reading/guide/question-map.ts'

export function reports(b: Board) {
  const undone = new Set(b.log.map(e => e.undo))
  return b.log.filter((e): e is Entry & { report: Report } => !!e.report && !undone.has(e.revision)).reverse()
}
export function viewReport(r: Report, task?: Task, submit?: () => void, example = false, jump?: (line:number) => void) {
  const again = () => viewReport(r,task,submit,example,jump)
  const title = (example ? '示例 · 预填内容 · ' : submit ? '待确认 · ' : '快照 · ') + modeTitle(r)
  const byQuestion = action('按问题阅读',() => {
    const host = part('section')
    questionMap(host,reportReading(r),{exit:'返回报告',leave:again})
    open(title,host)
  },'soft')
  const parts = [hint(r.path + ' · v' + r.base),heading(r.goal),part('div',r.summary,'audit-summary'),byQuestion,hint(coverage(r))]
  const scope = part('details')
  scope.append(part('summary','核对资料范围 · ' + r.sources.length + ' 份'))
  for (const d of r.sources) scope.append(hint(d.id + ' · ' + d.name + ' · 引用 ' + d.cited + '/' + d.total + ' 段'))
  parts.push(scope)
  for (const [i,c] of r.checks.entries()) {
    const group = part('section','','audit-check')
    group.append(part('span', (i+1) + '　' + (c.status ? c.status + ' · ' + c.priority + '优先级' : '摘读'),'chip'))
    if (c.expected) group.append(caption('预期'),text(c.expected))
    group.append(caption('判断'),text(c.claim))
    if (!c.refs.length) group.append(hint('尚无原文依据'))
    for (const ref of c.refs) {
      const name = r.sources.find(d => ref.section.startsWith(d.id + '.'))!.name
      const quote = part('div','','audit-quote')
      quote.append(hint(name + ' · ' + ref.section + ' L' + ref.line),part('div',ref.quote))
      quote.append(action('看上下文',safe(async () => browse(task ?? await recall(r.id),again,ref.section)),'flat'))
      if (jump && ref.section.startsWith('D1.')) quote.append(action('在图中定位',() => jump(ref.line),'flat'))
      group.append(quote)
    }
    if (c.status) group.append(caption('影响'),text(c.impact),caption('建议'),text(c.action),caption('复验'),text(c.retest))
    parts.push(group)
  }
  if (r.gaps.length) parts.push(caption('还缺哪些证据？'), ...r.gaps.map(g => text('· ' + g)))
  parts.push(caption('下一步'), text(r.next),hint('引文已与快照逐字核对。请自行判断证据是否充分。'))
  if (submit) parts.push(action('确认存档到节点',submit,'primary'),hint('只保存报告，不改节点文字，也不采纳提案。本机连接可在任务中断开。'))
  const tools = row(action('下载报告 Markdown',() => download((example ? '示例-' : '') + r.mode + '-' + r.id.slice(0,8) + '.md', (example ? '预填示例，仅演示报告结构。\n\n' : '') + reportText(r)),'soft'))
  if (!task) tools.append(action('核对原始资料',safe(async () => browse(await recall(r.id),again))))
  parts.push(tools)
  open(title,...parts)
}
export function originalReport(a: Controls) {
  return safe(async () => {
    const { board,n } = a
    const { report,task,nodes } = await loadReview(board.id)
    const save = n.id === report.node && board.revision === report.base ? safe(async () => {
      await keep(task)
      a.write({ action:'存档报告',report })
    }) : undefined
    viewReport(report,task,save,false,line => a.pick(nodes[line-1]!.id))
  })()
}
export function audit(a: Controls) {
  const { board, n } = a
  const panel = el('#detail'), list = part('div','','cards')
  const active = reports(board).filter(e => e.focus === n.id)
  const work: Work = { ...a, reload, preview:viewReport }
  async function reload() {
    try {
      const previous = !n.parent ? board.snapshot?.omitted ?? [] : []
      const tasks = (await Promise.all([n.id,...previous].map(id => taskList(board.id,id)))).flat()
      list.replaceChildren()
      if (tasks.length) list.append(caption('本节点任务 · ' + tasks.length))
      for (const t of tasks) {
        const status = t.node !== n.id ? '历史任务' : ticket(t.id) ? '连接中' : active.some(e => e.report.id === t.id) ? '已存档' : t.base === board.revision ? '待交接' : '旧版'
        const card = action('',safe(async () => workspace(work,await recall(t.id))),'card')
        card.append(part('span', (t.mode === 'read' ? '读文档' : '审计') + ' · ' + t.goal),part('small','v' + t.base + ' ' + status))
        list.append(card)
      }
    } catch (e) { fail(e) }
  }
  const review = mapReview(board.id)
  if (review) {
    const box = part('div','','audit-summary')
    const { result } = review
    const counts = ['符合','偏差','待核实'].map(s => result.checks.filter(c => c.status === s).length + ' 项' + s)
    box.append(hint('原图审计 · ' + counts.join(' / ')),text(result.summary),
      action('查看整图报告 →',() => originalReport(a),'primary wide'))
    if (board.revision) box.append(hint('报告依据导入时的原图，未包含本机后续操作。'))
    panel.append(box)
  }
  panel.append(heading(n.label))
  if (board.id==='v2') {
    if (a.file) panel.append(hint(a.file))
    if (!n.locked && !n.proposal) panel.append(action('与 Agent 协作',a.agent,'soft wide','bubble'))
  }
  panel.append(hint('从当前节点出发，选资料、交给 Agent，再回来核对原文和结论。'),
    action('让 AI 读文档',() => setup(work,'read'),'soft wide','search'),
    action('发起审计',() => setup(work,'audit'),'primary wide','check'),list)
  if (active.length) panel.append(caption('已存档 · ' + active.length))
  for (const e of active) {
    const card = action('',() => viewReport(e.report),'card')
    const body = part('div')
    body.append(part('strong',modeTitle(e.report) + ' · 基于 v' + e.base),text(e.report.summary),hint(coverage(e.report)))
    if (board.log.some(x => x.revision > e.revision && x.focus === n.id && !x.report)) body.append(hint('节点已有后续操作，请复核。'))
    card.append(body)
    panel.append(card)
  }
  const guide = part('div','','audit-guide')
  guide.append(caption('先看一份审计示例'), text('旧稿会覆盖新版吗？'),hint('对照两版保存函数，查看差异、影响和复验方法。'),
    action('查看示例报告 →',safe(async () => { const { result,task } = await demo(); viewReport(result,task,undefined,true) }),'flat'))
  if (!review && board.id!=='v2') panel.append(guide)
  panel.append(hint('工作台不会自动调用模型。线上可离线交换任务包，本机预览可连接同机 Agent。'))
  void reload()
}
