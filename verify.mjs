import { run } from 'node:test'
import { relative } from 'node:path'
import { buildIndex, fingerprint } from './architecture.mjs'

// Only this build receives the results. A plain build or dev server never reuses them.
const index = buildIndex()
const files = index.map(f=>f.path).filter(p=>p.startsWith('test/') && p.endsWith('.test.mjs'))
const passed = {}
let totals
for await (const { type, data } of run({files})) {
  if (type==='test:fail') console.error('✖',data.name,data.details.error)
  if (type==='test:summary' && !data.file) totals = data.counts
  if (type!=='test:pass' || data.skip || data.todo || data.details.type==='suite') continue
  const path = relative(process.cwd(),data.file)
  passed[path] = (passed[path] ?? 0)+1
  console.log('✔',data.name)
}
console.log('tests',totals?.tests,'pass',totals?.passed,'fail',totals?.failed)
if (!totals || !totals.passed || totals.failed || totals.cancelled || totals.passed!==Object.values(passed).reduce((a,b)=>a+b,0))
  throw Error('无法确认测试结果，停止构建')
process.env.MINDMAP_TEST_RUN = JSON.stringify({passed,fingerprint:fingerprint(index)})
const {build} = await import('vite')
await build()
await build({mode:'host'})
