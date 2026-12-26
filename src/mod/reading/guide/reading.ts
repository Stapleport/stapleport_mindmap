import { mapTitles } from '../../../core/project/v2-project.ts'
import type { Report } from '../../../core/audit/audit-report.ts'
import { mapReview, originalOutline } from '../../delivery/map-reviews.ts'
import { agentGuide } from './agent-reading.ts'

// Short labels are editorial, keyed by the original criterion, never by display order.
const questions: Record<string,[string,string]> = {
  '区分实现与测试': ['能找到验证功能的测试吗？','沿功能节点分别查看实现和测试。'],
  '保留过期草稿': ['两个窗口改同一条路线会怎样？','先保存的路线生效，旧稿留作对照。'],
  '更名后复核关联': ['函数改名后，原链接还能用吗？','还需要查看新名字和链接目标。'],
  '保留上级入口': ['缩小窗口后怎么回到展馆？','使用当前展区上方的返回入口。'],
  '列出收起的数量': ['还有多少展台没展开？','示例窄窗只有展开按钮，缺少数量。'],
  '返回时恢复位置': ['看完展区，能回到原来的位置吗？','设计要求恢复浏览位置，还缺返回后的记录。'],
  '核对预约日期': ['哪天可以领书？','在预约单指定的日期到场。'],
  '确认柜台位置': ['柜台设在哪里？','到东厅找蓝色服务台。'],
  '确认自助柜位置': ['自助柜设在哪里？','到西厅找橙色自助柜。'],
  '说明柜门异常处理': ['柜门没打开怎么办？','模拟公告建议按屏幕上的求助键，指南还没写这一步。'],
  '核实闭馆后安排': ['闭馆后还能领取吗？','延时服务还没有确定。']
}
const purpose: Record<string,string> = {
  'system/mindmap-v2':'在虚构的场馆图里，沿着问题查证设计，比较两份路线草稿。',
  'system/mindmap-v2-view':'选中插画展区，观察窗口宽度变化带来的布局差异。',
  'system/agent-system':'虚构书展示例。先核对预约，再按预约单选择柜台或自助柜。'
}
type Source = { quote: string, from: string, node?: string }
export type Part = { title: string, answer: string, claim: string, status: string, expected?: string, verdict?: string, impact?: string, action?: string, retest?: string, refs: Source[] }
export type Section = { title: string, answer: string, parts: Part[] }
export type Guide = { title: string, lead: string, summary: string, sections: Section[], pairs: [Part,Part][] }
export type Reading = Pick<Report,'goal'|'summary'|'next'|'gaps'> & {
  origin: string, lead: string, parts: Part[], guide?: Guide, project?: string
}

export function mapReading(id: string): Reading | undefined {
  const entry = mapReview(id)
  if (!entry) return
  const { nodes, map } = originalOutline(id)
  const { result, goal, doc } = entry
  const bookFair = id === 'system/agent-system'
  const reading: Reading = {
    goal, origin: (mapTitles[id as keyof typeof mapTitles] ?? map.root.label) + ' · 原图审计', lead: purpose[id] ?? result.summary,
    summary: result.summary, next: result.next, gaps: result.gaps,
    parts: result.checks.map(c => {
      const [title,answer] = questions[c.expected] ?? [c.expected,c.claim]
      const verdict = c.status === '符合' ? '示例一致'
        : c.status === '偏差' ? '示例缺项' : c.status
      return { ...c, title, answer, verdict, refs: c.refs.map(r => {
        const node = r.section.startsWith('D1.') ? nodes[r.line-1] : undefined
        return { quote:r.quote, node:node?.id, from:node ? '原图' : doc.name + ' · L' + r.line }
      }) }
    })
  }
  if (bookFair) reading.guide = agentGuide(nodes,reading.parts)
  else if (id.startsWith('system/mindmap-v2')) reading.project = id.endsWith('-view')?'reading':'root'
  return reading
}

export function reportReading(r: Report): Reading {
  return {
    goal:r.goal, origin:(r.mode === 'read' ? '文档问答' : '审计报告') + ' · 第 ' + r.base + ' 版',
    lead:r.summary, summary:r.summary, next:r.next, gaps:r.gaps,
    parts:r.checks.map((c,i) => ({
      ...c, title:c.expected ?? '摘读 ' + (i+1), answer:c.claim, status:c.status ?? '摘读',
      refs:c.refs.map(ref => ({
        from:(r.sources.find(s => ref.section.startsWith(s.id+'.'))?.name ?? ref.section) + ' · L' + ref.line,
        quote:ref.quote
      }))
    }))
  }
}

export function outcome(reading: Reading) {
  return ['符合','偏差','待核实','摘读'].map(status => ({
    status, parts:reading.parts.filter(p => p.status === status)
  })).filter(g => g.parts.length)
}
