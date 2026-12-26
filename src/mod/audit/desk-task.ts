import { action, caption, field, hint, part, row, text, type Controls } from '../../shared/ui/controls.ts'
import { copy, download, fail, open } from '../../shared/ui/dialog.ts'
import { createTask, guidance, label, modeTitle, passage, search, sections, template, type Document, type Task } from '../../core/audit/audit.ts'
import { connect, keep, localAgent, ticket } from './audit-files.ts'
import { materials, route } from './audit-example.ts'
import { mapOutline } from '../../core/board/map-outline.ts'
import filesIndex from 'virtual:v2-index'
import { projectScope, auditScope } from '../../core/project/v2-project.ts'
import { pathOf, item } from '../../core/board/desk-data.ts'
import { parseResult, validate, type Report } from '../../core/audit/audit-report.ts'

export type Work = Controls & { reload: () => void, preview: (r: Report, task: Task, submit?: () => void) => void }
export function safe(fn: () => Promise<unknown>) {
  let busy = false
  return async () => {
    if (busy) return
    busy = true
    try { await fn() } catch (e) { fail(e) } finally { busy = false }
  }
}
function readonly(name: string, value: string, rows: number) {
  const box = field(name,value,rows)
  box.readOnly = true
  return box
}
export function setup(a: Work, mode: Task['mode']) {
  const { n, board } = a
  const {group:m,check} = projectScope(board.id==='v2' ? pathOf(board,n) : [])
  const rule = check && item(board,check[0])
  const scope = m && (m.id===n.id || (rule && m.checks.some(c=>c[0]===rule.id))) ? auditScope(filesIndex,m,rule?.id ?? n.id) : undefined
  const goal = field('这次要回答的具体问题', n.proposal?.title ?? scope?.goal ?? board.question, 2)
  const checklist = field('每行一项，留空由 Agent 拆分', n.rule === 'no-overwrite' ? '旧稿不能覆盖新版\n基准版本一致时可以正常保存\n发生冲突时保留两份修改' : '', 3)
  const files = document.createElement('input')
  files.type = 'file'
  files.multiple = true
  files.accept = '.md,.txt,.ts,.json,.js,.csv,.tsx,.mjs,.sol,.mdx,.log'
  files.setAttribute('aria-label','选择本地文档')
  const pasted = field('可直接粘贴补充资料，支持 Markdown 标题', '', 3)
  const list = part('div','','cards')
  const chosen = new Set<Document>()
  function add(doc: Document, checked = true) {
    if (checked) chosen.add(doc)
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = checked
    box.onchange = () => box.checked ? chosen.add(doc) : chosen.delete(doc)
    const name = part('label','','row')
    name.append(box,part('span',doc.name))
    const peek = part('details')
    peek.append(part('summary',doc.text.length + ' 字 · 展开预览'), part('pre',doc.text.slice(0,2400) + (doc.text.length > 2400 ? '\n…' : '')))
    list.append(name,peek)
  }
  materials(n).forEach(doc => add(doc))
  if (scope && m) {
    checklist.value = m.checks.filter(c=>m.id===n.id || c[0]===rule?.id).map(c=>item(board,c[0])?.label ?? c[1]).join('\n')
    add(scope.doc)
    if (a.file && !scope.doc.text.includes(a.file+' · SHA-256 ')) {
      const selected = filesIndex.find(f=>f.path===a.file)
      if (selected) add({name:'选中文件.md',text:'# '+selected.path+'\nSHA-256 '+selected.digest+'\n'+
        selected.symbols.map(s=>s.name+' L'+s.start+'–'+s.end).join('\n')})
    }
  }
  const branch = mapOutline(board,rule || n)
  if (branch.nodes.length > 1) add(branch.doc, !n.parent || !!scope)
  if (n.parent) add(mapOutline(board).doc,false)
  files.onchange = safe(async () => {
    const batch = Array.from(files.files ?? [])
    files.value = ''
    if (batch.length > 24 || batch.reduce((sum,f) => sum+f.size,0) > 4000000) throw Error('一次最多选择 24 个文件，合计不超过 4 MB')
    const docs = await Promise.all(batch.map(async f => ({ name:f.name, text:new TextDecoder('utf-8',{ fatal:true }).decode(await f.arrayBuffer()) })))
    docs.forEach(doc => add(doc))
  })
  open(mode === 'read' ? '让 AI 读文档' : '发起审计', caption('要弄清什么？'), goal,
    hint(mode === 'read' ? '先找直接回答问题的段落，再列出未找到的条件。' : '按预期、实际表现、影响、建议和复验方法，逐项对照。'),
    ...(mode === 'audit' ? [caption('检查清单 · 可选'),checklist] : []),
    caption('带哪些资料？'), list, files, pasted,
    hint('会在本机浏览器保存勾选的全文、问题和节点路径。请先排除敏感内容。此步不会连接 Agent。'),
    action('生成任务',safe(async () => {
      const docs = [...chosen]
      if (pasted.value.trim()) docs.push({ name:'补充资料.md', text:pasted.value })
      const criteria = mode === 'audit' ? checklist.value.split('\n').map(s => s.trim()).filter(Boolean) : []
      const task = await createTask({ board:board.id,node:n.id,path:route(board,n),mode,base:board.revision,goal:goal.value,criteria },docs)
      sections(task)
      await keep(task)
      a.reload()
      workspace(a,task)
    }),'primary'))
}
export function browse(task: Task, back: () => void, start = '') {
  const index = sections(task)
  const q = field('搜标题、关键词、函数名',start,1)
  q.maxLength = 160
  const body = part('div','','cards'), selected = new Set<string>()
  const prompt = action('复制选段任务',() => {
    try {
      if (!selected.size) throw Error('先勾选希望 Agent 阅读的段落')
      const excerpts = index.filter(s => selected.has(s.id)).map(s => label(s) + '\n' + passage(s)).join('\n\n')
      const input = readonly('选段任务',[guidance,'仅依据下列选段，按模板只返回 JSON。','问题 · ' + task.goal, task.path,
        JSON.stringify(template(task)),excerpts].join('\n\n'),10)
      open('交给 Agent', hint('检查下方内容后复制，返回工作台导入结果。'), input,copy(input),action('返回',back))
    } catch (e) { fail(e) }
  },'soft')
  let page = 0
  function render() {
    try {
      const found = index.some(s => s.id === q.value) ? index.filter(s => s.id === q.value) : search(index,q.value)
      const subset = found.slice(page*10,page*10+10)
      body.replaceChildren(hint('找到 ' + found.length + ' 段 · 第 ' + (page+1) + ' 页'))
      for (const s of subset) {
        const entry = part('details')
        if (s.id === start || found.length === 1) entry.setAttribute('open','')
        entry.append(part('summary',label(s)),part('pre',passage(s)))
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.setAttribute('aria-label','选择 ' + s.id)
        box.checked = selected.has(s.id)
        box.onchange = () => {
          if (box.checked && selected.size >= 4) { box.checked = false; fail('一次最多复制 4 段'); return }
          if (box.checked) selected.add(s.id)
          else selected.delete(s.id)
          prompt.textContent = '复制选段任务 · ' + selected.size
        }
        body.append(row(box,entry))
      }
      const footer = row()
      if (page) footer.append(action('上一页',() => { page--; render() }))
      if ((page+1)*10 < found.length) footer.append(action('下一页',() => { page++; render() }))
      body.append(footer)
    } catch (e) { body.replaceChildren(text(String(e))) }
  }
  q.oninput = () => { page = 0; render() }
  render()
  open('文档目录 · ' + index.length + ' 段',hint('展开标题查看原文与行号。也可以勾选最多 4 段，复制给其他会话。'),q,body,row(prompt,action('返回',back)))
}
function receive(a: Work, t: Task, raw = '') {
  const input = field('粘贴 Agent 的结果 JSON',raw,6)
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.json'
  file.setAttribute('aria-label','选择结果 JSON')
  file.onchange = safe(async () => {
    const f = file.files?.[0]
    if (!f) return
    if (f.size > 512000) throw Error('结果文件过大')
    input.value = await f.text()
  })
  const preview = () => {
    try {
      const report = validate(t,parseResult(input.value))
      a.preview(report,t, t.node === a.n.id && t.base === a.board.revision ? () => a.write({ action:'存档报告', report }) : undefined)
    } catch (e) { fail(e) }
  }
  open('核对结果',hint('核对任务、版本、段号、行号和原文。保存前请逐项判断证据是否支持结论。'), file,input,
    row(action('核对并预览',preview,'primary'),action('返回任务',() => workspace(a,t))))
  if (raw) preview()
}
export function workspace(a: Work, t: Task) {
  const again = () => workspace(a,t)
  const live = ticket(t.id)
  const parts = [hint('基于第 ' + t.base + ' 版 · ' + t.docs.length + ' 份资料 · ' + sections(t).length + ' 段'),
    text(t.goal),...(t.criteria?.length ? [hint('逐项核对 · ' + t.criteria.join(' / '))] : []),action('查目录与原文',() => browse(t,again),'soft','search')]
  if (a.n.id !== t.node) parts.push(text('这份历史任务可以查看和导出。如需存档，请在对应内容上重新发起。'))
  else if (a.board.revision !== t.base) parts.push(text('脑图已更新。这份任务只可查看与导出，请基于新版重新发起。'))
  if (live) {
    const prompt = readonly('本机接入指令', '请在项目根目录先运行以下命令。\nnode agent.mjs index ' + live.key +
      '\n按返回流程和 AGENT-GUIDE.md 按需查证，用同一任务码运行 check 和 submit。仅交报告，不改工程。',5)
    parts.push(caption('把这条指令给同机 Agent'),prompt,copy(prompt),
      hint('任务码允许读取所有入选段落。仅交给可信的本机 Agent，有效至 ' + new Date(live.until).toLocaleTimeString('zh-CN') + '。'),
      action('接收 Agent 结果',safe(async () => {
        const result = await connect(t,'pull')
        if (result.raw) receive(a,t,result.raw)
        else fail('尚未收到结果。请在 Agent 执行 submit 后再接收。')
      }),'primary'),
      action('断开本机连接',safe(async () => { await connect(t,'stop'); a.reload(); again() })))
  } else if (a.n.id === t.node && a.board.revision === t.base && localAgent()) {
    parts.push(caption('同一台电脑上的 Agent'), hint('连接后生成一条可复制的指令。入选资料将在本机服务内存保留最多一小时。'),
      action('连接本机 Agent',safe(async () => { await connect(t,'start'); a.reload(); again() }),'primary'))
  }
  parts.push(caption('离线交接'),hint('任务包包含勾选的全文。Agent 可用 node agent.mjs index 读取目录，再按需取段。'),
    row(action('下载任务包',() => download('task-'+t.id.slice(0,8)+'.json',t),'soft'),action('导入结果',() => receive(a,t),'soft')))
  open(modeTitle(t) + ' · 交给 Agent', ...parts)
}
