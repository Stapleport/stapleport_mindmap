import { identity, keys, modeTitle, scopeOf, sections, stringOf, type Task } from './audit.ts'

type Citation = { section: string, line: number, quote: string }
type Check = { claim: string, refs: Citation[], status: string, priority: string, expected: string, impact: string, action: string, retest: string }
type Result = { summary: string, checks: Check[], gaps: string[], next: string }
export type Report = ReturnType<typeof validate>
export function parseResult(raw: string) {
  try { return JSON.parse(stringOf(raw, 128000).trim().replace(/^\x60{3}(?:json)?\s*/, '').replace(/\s*\x60{3}$/, '')) }
  catch { throw Error('请提供完整的结果 JSON，限 128000 字符') }
}
export function validate(t: Task, result: Result) {
  keys(result, 'protocol id board node base mode summary checks gaps next')
  const fields = identity(t)
  for (const [k,v] of Object.entries(fields)) if (Reflect.get(result,k) !== v) throw Error('结果与当前任务、资料或版本不符 · ' + k)
  if (!Array.isArray(result.checks) || result.checks.length > 60 || !Array.isArray(result.gaps) || result.gaps.length > 60)
    throw Error('checks 和 gaps 各限 60 条')
  if (!result.checks.length && !result.gaps.length) throw Error('请列出带引用的结论或证据缺口')
  if (result.checks.length < (t.criteria?.length ?? 0)) throw Error('检查清单未完成，缺证项请标待核实')
  const index = sections(t)
  const byId = new Map(index.map(s => [s.id,s]))
  const used = new Set<string>()
  const checks = result.checks.map((c,i) => {
    keys(c, t.mode === 'read' ? 'claim refs' : 'claim refs status priority expected impact action retest')
    const field = (name: string) => stringOf(Reflect.get(c,name), 1500, '第 ' + (i+1) + ' 项 ' + name)
    const claim = field('claim')
    const fixed = t.criteria?.[i]
    if (fixed && c.expected !== fixed) throw Error('请保留清单第 ' + (i+1) + ' 项的 expected 原文和顺序')
    const missing = fixed && c.status === '待核实' && result.gaps.length
    if (!Array.isArray(c.refs) || (!c.refs.length && !missing) || c.refs.length > 10) throw Error('第 ' + (i+1) + ' 项需要 1 到 10 条原文引用，清单缺证请标待核实并填写 gaps')
    const refs = c.refs.map(ref => {
      keys(ref, 'section line quote')
      const section = stringOf(ref.section, 30, '段号'), line = ref.line
      const s = byId.get(section), quote = stringOf(ref.quote, 400, '引文')
      if (!s || !Number.isInteger(line) || !s.lines[line-s.start]?.includes(quote))
        throw Error('引文与原文不符 · ' + section + ' L' + line + '，请按 read 返回的行号逐字摘录')
      used.add(s.id)
      return { section, line, quote }
    })
    if (t.mode === 'read') return { claim, refs }
    const status = field('status'), priority = field('priority')
    if (!['符合','偏差','待核实'].includes(status) || !['高','中','低'].includes(priority)) throw Error('状态限符合、偏差、待核实，优先级限高、中、低')
    return { claim, refs, status, priority, expected: field('expected'), impact: field('impact'), action: field('action'), retest: field('retest') }
  })
  return { ...scopeOf(t), ...fields, summary: stringOf(result.summary, 3000, '摘要'), checks,
    gaps: result.gaps.map(g => stringOf(g, 1200, '缺口')), next: stringOf(result.next, 2000, '下一步'),
    sources: t.docs.map((d,i) => {
      const id = 'D' + (i+1)
      const parts = index.filter(s => s.id.startsWith(id + '.'))
      return { id, name: d.name, cited: parts.filter(s => used.has(s.id)).length, total: parts.length }
    }), total: index.length, cited: used.size }
}
export const coverage = (r: Report) => '引用 ' + r.cited + ' / ' + r.total + ' 段 · ' + r.checks.length + ' 条结论 · ' + r.gaps.length + ' 项缺口'
function plain(s: string) {
  return s.replace(/\s+/g, ' ').replace(/[\\\x60*_{}\[\]()<>#+.!|~$&-]/g, '\\$&')
}
export function reportText(r: Report) {
  const lines = ['# ' + modeTitle(r) + ' · ' + plain(r.goal), '', plain(r.path) + ' · v' + r.base,
    '', '任务 ' + r.id, '', '## 结论', '', plain(r.summary), '', coverage(r),
    '', '仅核对了所引原文与任务快照的一致性。引用数量不代表阅读或测试覆盖率，判断仍需人工复核。', '', '## 取证范围', '']
  for (const d of r.sources) lines.push('- ' + d.id + ' · ' + plain(d.name) + ' · 引用 ' + d.cited + '/' + d.total + ' 段')
  r.checks.forEach((c,i) => {
    lines.push('', '## ' + (i+1) + '　' + (c.status ? c.status + ' · ' + c.priority + '优先级' : '文档摘读'), '')
    if (c.expected) lines.push('**预期**　' + plain(c.expected), '')
    lines.push('**判断**　' + plain(c.claim), '')
    for (const f of c.refs) lines.push(f.section + ' L' + f.line, '', '    ' + f.quote, '')
    if (!c.refs.length) lines.push('尚无原文依据。', '')
    if (c.status) lines.push('**影响**　' + plain(c.impact), '', '**建议**　' + plain(c.action), '', '**复验**　' + plain(c.retest))
  })
  lines.push('', '## 证据缺口', '', ...r.gaps.map(g => '- ' + plain(g)))
  if (!r.gaps.length) lines.push('未列出缺口，仍需核对未引用的范围。')
  lines.push('', '## 下一步', '', plain(r.next))
  return lines.join('\n') + '\n'
}
