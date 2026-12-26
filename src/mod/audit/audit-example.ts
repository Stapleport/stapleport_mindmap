import sources from 'virtual:projects'
import { createTask, identity, type Document } from '../../core/audit/audit.ts'
import { validate } from '../../core/audit/audit-report.ts'
import { pathOf, type Board, type Item } from '../../core/board/desk-data.ts'

const samples = () => sources.flatMap(s => s.text ? [{ name: [s.repo,s.version,s.path].join('/'), text: s.text }] : [])
export function materials(n: Item): Document[] {
  const data = ['# 节点', n.label, '当前状态 · ' + (n.state ?? '尚无决定')]
  if (n.proposal) data.push('# 建议记录', n.proposal.title, n.proposal.text, n.proposal.why, n.proposal.basis)
  if (n.notes?.length) data.push('# 讨论记录', ...n.notes)
  const files = [{ name:'当前节点.md', text:data.join('\n') }]
  if (n.evidence) files.push({ name:n.evidence.path + '（选段）', text:n.evidence.excerpt })
  if (n.rule) files.push(...samples())
  return files
}
export const route = (b: Board,n: Item) => pathOf(b,n).map(m => m.label).join(' › ')
export async function demo() {
  const task = await createTask({ board:'conflict', node:'guard', base:0, path:'教学样本 › 并行编辑 › 点击保存',
    mode:'audit', goal:'另一窗口先保存后，旧稿能覆盖新版吗？' }, [
    { name:'保存约定.md', text:'# 版本检查\n只有基准版本与当前版本一致时，才允许写入。\n# 界面\n冲突时让人对照两份修改。' },
    ...samples().filter(d => d.name.startsWith('storage/')).sort((a,b) => a.name.localeCompare(b.name))
  ])
  const result = validate(task, { ...identity(task), summary:'v1 会拦下旧稿。v2 只拦截版本号更大的草稿，旧稿反而能覆盖新版。',
    checks: [
      { status:'偏差', priority:'高', expected:'基准版和当前版一致才保存。', claim:'当前是第 4 版，旧稿是第 3 版。v2 中 3 > 4 不成立，会继续写入。',
        impact:'晚保存的人可能覆盖别人刚确认的内容。', action:'恢复 v1 的版本检查，让旧稿进入冲突处理。',
        retest:'分别用第 3、4、5 版保存到第 4 版，只有第 4 版应成功。本例为源码推演。',
        refs:[{section:'D1.1',line:2,quote:'只有基准版本与当前版本一致时，才允许写入。'},
          {section:'D2.1',line:4,quote:'if (base !== current.version)'},{section:'D3.1',line:4,quote:'if (base > current.version)'},
          {section:'D3.1',line:9,quote:"return { status: 'saved', current: next }"}] }
    ], gaps:['没有浏览器操作记录，无法确认冲突后两份输入能否恢复。'], next:'先对照两个保存函数，再补做双窗口冲突试验。' })
  return { task, result }
}
