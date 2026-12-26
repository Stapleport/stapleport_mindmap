import { el } from '../../shared/ui/ui.ts'
import { ruleGuide } from '../../core/project/v2-project.ts'
import { children, pending } from '../../core/board/desk-data.ts'
import { action, caption, cards, heading, hint, part, row, text, type Controls } from '../../shared/ui/controls.ts'

export function review(a: Controls,withTools=false,hasPlans=false) {
  const { board, n, pick } = a
  const panel = el('#detail'), p = n.proposal
  const compact = !withTools
  if (p && pending(n)) {
    const chip = part('span', n.state ?? (board.id === 'agreement' || board.id === 'conflict' ? 'Agent 建议' : '待审阅'), 'chip')
    const diff = part('div', '', 'diff')
    diff.append(caption('当前文字'), part('div', n.label, 'old'), caption('建议改为'), part('strong', p.text))
    const explanation = part('div','','why')
    explanation.append(text(p.why), caption('举个例子'), text(p.example), caption('核对依据'), text(p.basis))
    panel.append(row(chip, hint((['agreement','conflict'].includes(board.id) && !board.log.some(e => e.action === '提案' && e.focus === n.id) ? '内置示例 · ' : '') + '基于第 ' + p.base + ' 版')), heading(p.title), diff, explanation)
    if (n.state === '待复核') panel.append(text('依据已变，请核对后再决定。'))
    panel.append(hint('只更新本机这一条，其他节点保持原样。'),
      action('预确认并看图', () => n.state === '待复核' ? a.decide('采纳') : a.write({ action: '采纳', text: p.text }, p.why), 'primary wide', 'check'),
      row(action('修改建议', () => a.decide('采纳'), 'soft'), action('暂缓', () => a.decide('暂缓')), action('拒绝', () => a.decide('驳回'),'reject')))
  } else if (!compact || !hasPlans) {
    const group = children(board, n.id)
    const last = board.log.findLast(e => e.after.some(x => x.id === n.id) && e.action !== '讨论' && !e.report)
    if (!compact || n.locked || n.state) panel.append(part('span', n.locked ? '只读副本' : n.state==='驳回'?'已拒绝':n.state ?? '当前节点', 'chip'), heading(n.label))
    const undone = new Set(board.log.map(e=>e.undo))
    const decision = board.log.findLast(e=>e.batch && e.focus===n.id && !undone.has(e.revision))
    if (decision?.action==='分层拒绝' && decision.batch) {
      panel.append(caption('已拒绝 · '+decision.batch.plan.title+' · '+decision.batch.pick.length+' 项'),
        hint('第 '+decision.revision+' 版 · 原图未变'+(decision.reason?' · '+decision.reason:'')))
    }
    if (last) {
      if (last.before[0]?.id===n.id && last.before[0].label !== n.label) panel.append(hint('原文 · ' + last.before[0].label))
      panel.append(text(last.reason || '本机已保存。'), hint('第 ' + last.revision + ' 版 · 已写入并回读'))
    }
    if (n.state === '待复核') panel.append(action('复核当前文字', a.edit, 'primary wide'))
    if (n.state === '驳回' && p) panel.append(text('保留原文。已拒绝「' + p.text + '」。'))
    if (n.state && !pending(n)) panel.append(action(board.items.some(pending) ? '审阅下一条' : '回看全部结果', a.next, 'primary wide', 'jump'))
    if (group.length) panel.append(caption('下级节点 · ' + group.length), cards(board, pick, group))
    else if (compact && !n.state && !n.proposal) {
      const guide = board.id==='v2' && ruleGuide(n.id,n.label)
      if (guide) panel.append(text(guide))
    }
    else if (!compact && !last && !decision && !n.locked) panel.append(text('直接改写这条内容，或把任务交给 Agent，带回建议逐条核对。'))
    if (n.locked) panel.append(hint('只读内容，保留原文。'))
    else if (!compact) panel.append(row(action('修改文字', a.edit, 'soft'), action('与 Agent 协作', a.agent, 'soft')))
  }
  if (n.notes?.length) {
    if (withTools) panel.append(action('查看讨论 · ' + n.notes.length, a.discuss, 'flat', 'bubble'))
    else panel.append(caption('备注 · '+n.notes.length),...n.notes.map(note=>part('div',note,'entry')))
  }
  if (!panel.childElementCount) panel.append(hint('这里暂无待确认的改动。'))
}
