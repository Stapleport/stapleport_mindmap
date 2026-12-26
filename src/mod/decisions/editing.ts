import { el } from '../../shared/ui/ui.ts'
import { item, parseProposal, pending, task, uuid, type Board, type Item } from '../../core/board/desk-data.ts'
import { undoable, type Grant, type Request } from '../../core/board/desk-store.ts'
import type { Report } from '../../core/audit/audit-report.ts'
import { copy, fail, open } from '../../shared/ui/dialog.ts'
import { action, caption, field, hint, part, text, type Controls } from '../../shared/ui/controls.ts'

type Edit = '新增' | '讨论' | '采纳' | '驳回' | '暂缓' | '修改'
type Draft = { exception?:boolean, action: Edit, base: number, target: string, value: string, reason: string, key: string }

type EditorHost = {
  getBoard: () => Board, current: () => Item, session: string,
  writer: (target?: string, base?: number, key?: string) => Controls['write'],
  viewReport: (report: Report) => void, next: () => void, summary: () => void
}

export function editing({getBoard, current, session, writer, viewReport, next, summary}: EditorHost) {
  let grant: Grant | undefined
  const drafts = 'mindmap.desk.draft.' + encodeURIComponent(getBoard().id) + '.'
  function reviewConflict(r: Request, key?: string) {
    const board = getBoard()
    const n = item(board,r.target)
    const c = r.change
    const local = 'plan' in c ? [r.reason,JSON.stringify(c)].filter(Boolean).join('\n') : 'text' in c ? c.text : c.action === '提案' ? c.proposal.text : c.action === '依据' ? c.evidence?.excerpt : c.action === '存档报告' ? c.report.summary : r.reason
    const draft = field('本窗输入', c.action==='验收'?c.note:local || c.action)
    draft.readOnly = true
    const parts = [hint('另一窗口已先保存，本次没有写入。请对照两份内容。'),
      caption('第 ' + board.revision + ' 版 · 当前文字'), text(n?.label ?? '此节点已撤销或归档'),
      caption('第 ' + r.base + ' 版 · 本窗' + c.action), draft, copy(draft)]
    if (c.action === '存档报告') parts.push(action('查看旧版报告', () => viewReport(c.report), 'soft'))
    if (n && (c.action === '修改' || c.action === '采纳' || c.action === '新增' || c.action === '讨论')) {
      const kind = c.action === '采纳' ? '修改' : c.action
      parts.push(action('基于新版重新编辑', () => editor(kind, {
        action: kind, value: c.text, reason: r.reason, key: key ?? drafts + uuid(), target: n.id, base: board.revision
      }), 'primary'))
    }
    open('版本已变化', ...parts)
  }
  function editor(kind: Edit, saved?: Draft, exception = false) {
    const board = getBoard()
    const n = saved ? item(board, saved.target) : current()
    if (!n) {
      if (saved) open('原节点已撤销', text(saved.value), text(saved.reason))
      return
    }
    const d: Draft = saved ?? { exception, action: kind, target: n.id, base: board.revision, key: drafts + uuid(),
      value: kind === '采纳' ? n.proposal!.text : kind === '修改' ? n.label : '', reason: '' }
    const value = field(d.exception ? '在什么条件下，需要怎样特殊处理？' : kind === '讨论' ? '写下问题或补充背景' : '写入脑图的文字', d.value, 4)
    const reason = field('理由或后续安排（可选）', d.reason, 2)
    const parts = [hint('第 ' + board.revision + ' 版 · ' + n.label)]
    const persist = () => {
      d.value = value.value
      d.reason = reason.value
      try { localStorage.setItem(d.key, JSON.stringify(d)) } catch (e) { fail(e) }
    }
    reason.oninput = value.oninput = persist
    if (saved && d.base !== board.revision) {
      parts.push(text('这是第 ' + d.base + ' 版的草稿，保存前需核对新版。'))
    }
    if (kind === '驳回' || kind === '暂缓') parts.push(text('保留当前文字。' + (kind === '驳回' ? '同一建议将不再接受。' : '这条建议会留在待审列表中。')))
    else parts.push(value)
    if (kind !== '讨论') parts.push(reason)
    const write = writer(d.target, d.base, d.key)
    parts.push(action(['修改','新增','采纳'].includes(kind)?'预确认并看图':({ 讨论: '保存备注', 新增: d.exception ? '保存例外' : '添加子节点', 修改: '确认保存', 采纳: '确认采纳', 驳回: '确认拒绝', 暂缓: '确认暂缓' })[kind], () => {
      if (kind === '暂缓' || kind === '驳回') write({ action: kind }, reason.value)
      else if (kind === '新增') {
        if (!value.value.trim()) return fail('请填写内容')
        write({ action: kind, text: (d.exception ? '例外 · ' : '') + value.value.trim(), id: uuid() }, reason.value)
      }
      else write({ action: kind, text: value.value }, reason.value || (kind === '采纳' ? n.proposal?.why : ''))
    }, 'primary'), hint('输入后自动保留本机草稿，关闭后可从右栏底部找回。'))
    open(({ 新增: d.exception ? '补例外' : '添加子节点', 讨论: '记备注', 修改: '修改文字', 采纳: '修改并采纳', 驳回: '拒绝这条建议', 暂缓: '稍后再决定' })[kind], ...parts)
    if (value.isConnected) value.focus()
    else reason.focus()
  }
  function undo() {
    const board = getBoard()
    const old = undoable(board)
    if (!old) return
    const write = writer(old.focus)
    open('撤销第 ' + old.revision + ' 版的操作', text(old.action + ' · ' + (old.batch ? old.batch.plan.title+'（'+old.batch.pick.length+' 项）' : old.after[0]?.label ?? old.branch?.nodes[0]?.label ?? item(board,old.focus)?.label ?? old.focus)),
      hint('恢复本次操作前的状态，历史版本仍然保留。'), action('确认撤销', () => write({ action: '撤销' }), 'primary'))
  }
  function agent() {
    const b = getBoard(), n = current()
    const prompt = field('交给 Agent 的任务', task(b,n), 7)
    prompt.readOnly = true
    const input = field('粘贴 Agent 返回的 JSON', '', 5)
    const write = writer()
    const submit = (direct: boolean) => {
      try {
        const proposal = parseProposal(b,n,input.value)
        if (direct) write({ action: '委托改字', text: proposal.text }, proposal.why)
        else write({ action: '提案', proposal })
      } catch (e) { fail(e) }
    }
    const allowed = grant?.nodes.includes(n.id)
    const controls = [hint('复制下方任务到你的 Agent 会话，把返回的建议粘贴回来。本页不会自动发送内容。'), prompt, copy(prompt), input,
      action('导入建议并审阅', () => submit(false), 'primary')]
    if (b.id!=='v2') controls.push(caption('可选 · 本窗委托'),
      hint('仅限「' + n.label + '」的文字。新委托替换原委托，刷新或切换脑图即失效。仍需手动粘贴结果，不授予工程操作权限。'),
      action(allowed ? '撤回委托' : '允许本窗直接应用改字', () => {
        if (b !== getBoard() || current().id !== n.id) return fail('当前内容已变化，请重新核对委托范围')
        const entry = { node:n.id, label:n.label, revision:b.revision, time:Date.now(), action:allowed ? '撤回委托' : '允许本窗改字' }
        try { localStorage.setItem('mindmap.desk.grant.' + b.id + '.' + uuid(),JSON.stringify(entry)) }
        catch (e) { return fail(e) }
        grant = allowed ? undefined : { session, board: b.id, nodes: [n.id] }
        agent()
        el<HTMLTextAreaElement>('#content textarea:last-of-type').value = input.value
      }, 'soft'))
    if (allowed) controls.push(action('直接应用返回文字', () => submit(true), 'soft'))
    open('与 Agent 协作', ...controls)
  }
  function queue() {
    const board = getBoard()
    const keys = Object.keys(localStorage).filter(k => k.startsWith(drafts) && item(board,JSON.parse(localStorage.getItem(k)!).target))
    const count = board.items.filter(pending).length
    const bar = el('#queue')
    bar.replaceChildren(action(count ? '待审 ' + count + ' 条' : '回看结果', summary, count ? 'pending' : 'flat'), part('div','','grow'))
    if (keys.length) bar.append(action('草稿 ' + keys.length, () => {
      const entries = keys.map(k => JSON.parse(localStorage.getItem(k) || 'null') as Draft | null).filter(d => !!d)
      open('本机草稿', ...entries.map(d => action(d.action + ' · ' + (d.value || d.reason || '未填写'), () => editor(d.action, d), 'card')))
    }))
    if (count) bar.append(action(pending(current()) && count === 1 ? '查看全部' : '下一条 →', next, 'flat'))
  }
  return {editor, agent, undo, queue, drafts, reviewConflict, getGrant: () => grant, revoke: () => { grant = undefined }}
}
