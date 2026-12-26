import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadReview, mapReview } from '../src/mod/delivery/map-reviews.ts'
import { mapOutline } from '../src/core/board/map-outline.ts'
import { initialBoards, item, outline } from '../src/core/board/desk-data.ts'
import { reportText } from '../src/core/audit/audit-report.ts'
import { mapReading, outcome, reportReading } from '../src/mod/reading/guide/reading.ts'

test('整图和分支大纲按树序逐行定位，省略其他分支和私有讨论', () => {
  const b = outline('范围','甲\n  子项\n乙')
  b.items[1].notes = ['私有讨论']
  const {nodes,doc} = mapOutline(b,b.items[1])
  assert.equal(nodes.length,2)
  assert.deepEqual(nodes.map(n=>n.label),['甲','子项'])
  assert.doesNotMatch(doc.text,/乙|私有讨论/)
  assert.equal(mapOutline(b).nodes.length,4)
  assert.equal(mapReview(b.id),undefined)
  assert.equal(mapReading(b.id),undefined)
})

test('书展导读分组展示两种领书方式，保留原图引用和待确认事项',async () => {
  const id = 'system/agent-system'
  const { nodes } = await loadReview(id)
  const { guide, parts } = mapReading(id)
  assert.deepEqual(guide.sections.map(s => s.title),['核对预约','柜台领取','自助柜领取'])
  const [shared,counter,locker] = guide.sections.map(s => s.parts)
  assert.match(shared.map(p => p.answer).join(''),/取书码/)
  assert.doesNotMatch(shared.map(p => p.answer).join(''),/柜门|东厅/)
  assert.match(counter.map(p => p.answer).join(''),/东厅.*递交图书/)
  assert.doesNotMatch(counter.map(p => p.answer).join(''),/西厅|自助柜/)
  assert.match(locker.map(p => p.answer).join(''),/西厅.*柜门/)
  assert.doesNotMatch(locker.map(p => p.answer).join(''),/东厅|服务台/)
  assert.deepEqual(guide.pairs.map(([a,b]) => [counter.indexOf(a),locker.indexOf(b)]),[[0,0],[1,1],[2,2]])
  const questions = guide.sections.flatMap(s => s.parts)
  assert.equal(questions.length,new Set(questions).size)
  assert.deepEqual(parts.filter(p => !questions.includes(p)).map(p => p.expected),['核实闭馆后安排'])
  const labels = new Map(nodes.map(n => [n.id,n.label.replace(/\s*\n\s*/g,' ｜ ')]))
  for (const p of questions) {
    assert.ok(p.refs.some(r => r.node))
    for (const r of p.refs) if (r.node) assert.ok(labels.get(r.node).includes(r.quote))
    if (!parts.includes(p)) assert.equal(p.verdict,undefined)
  }
  assert.ok(locker.find(p => p.status==='偏差').refs.some(r => !r.node && r.quote.includes('求助键')))
})

for (const [name,size] of [['agent-system',18],['mindmap-v2',50],['mindmap-v2-view',40]]) {
  test(name + ' 主问题、短答、节点和结论逐项对应原图审计', async () => {
    const id = 'system/'+name
    const {report,nodes} = await loadReview(id)
    const book = mapReading(id)
    assert.equal(!!book.guide,name==='agent-system')
    assert.equal(book.goal,report.goal)
    assert.equal(book.summary,report.summary)
    assert.equal(book.next,report.next)
    assert.deepEqual(book.gaps,report.gaps)
    assert.equal(book.parts.length,report.checks.length)
    assert.equal(new Set(book.parts.map(c=>c.title)).size,book.parts.length)
    for (const [i,c] of report.checks.entries()) {
      const part = book.parts[i]
      assert.match(part.title,/？$/)
      assert.notEqual(part.answer,c.claim)
      assert.equal(part.claim,c.claim)
      assert.equal(part.status,c.status)
      assert.deepEqual(part.refs.map(r=>r.quote),c.refs.map(r=>r.quote))
      assert.deepEqual(part.refs.map(r=>r.node),c.refs.map(r=>r.section.startsWith('D1.') ? nodes[r.line-1].id : undefined))
    }
    const grouped = outcome(book).flatMap(group => {
      assert.ok(group.parts.every(c=>c.status === group.status))
      return group.parts
    })
    assert.deepEqual(new Set(grouped),new Set(book.parts))
    const generic = reportReading(report)
    assert.equal(generic.guide,undefined)
    assert.ok(generic.parts.every((p,i)=>p.title===report.checks[i].expected && p.refs.every(r=>!r.node)))
  })
  test(name + ' 整图审计与发布快照、节点定位和下载内容一致',async () => {
    const id = 'system/'+name
    const {report,task,nodes} = await loadReview(id)
    assert.equal(nodes.length,size)
    assert.ok(nodes.every(n=>!['确定区','待定区','常规','定制'].includes(n.label)))
    assert.doesNotMatch(task.docs[0].text,/【(确定区|待定区)/)
    const b = initialBoards().find(x => x.id === id)
    assert.equal(b.log.length,0)
    assert.ok(item(b,'0/1').locked)
    assert.equal(task.criteria.length,report.checks.length)
    for (const c of report.checks) {
      const links = c.refs.filter(r => r.section.startsWith('D1.'))
      assert.ok(links.length)
      for (const r of links) {
        const n = item(b,nodes[r.line-1].id)
        assert.ok(n.label.replace(/\s*\n\s*/g,' ｜ ').includes(r.quote))
      }
    }
    assert.equal(reportText(report),readFileSync(new URL('../examples/'+name+'.md',import.meta.url),'utf8'))
  })
}
