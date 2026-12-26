import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createTask, query, sections, template, verifyTask } from '../src/core/audit/audit.ts'
import { validate, reportText, parseResult } from '../src/core/audit/audit-report.ts'
import { reportReading, outcome } from '../src/mod/reading/guide/reading.ts'
import { initialBoards, item } from '../src/core/board/desk-data.ts'
import { apply, Conflict } from '../src/core/board/desk-store.ts'
import { bridge } from '../agent-bridge.mjs'

const scope = { board:'agreement',node:'publish',base:0,mode:'audit',goal:'可否上线？',path:'书展 / 上线' }
const docs = [{ name:'规则.md', text:'# 声明\r\n正文\r\n## 上线\r\n上线前核对展台编号。\n## 其他\n另有例外。' }]
const task = await createTask(scope,docs)
const result = t => {
  const r = template(t)
  r.summary = '<b>需要确认</b>'
  r.next = '向展馆确认'
  for (const c of r.checks) {
    c.claim = '上线前要核对编号'
    c.refs = [{section:'D1.2',line:4,quote:'上线前核对展台编号'}]
    if (t.mode === 'audit') Object.assign(c,{expected:c.expected || '先问',status:'符合',impact:'减少误操作',action:'保留',retest:'待检查'})
  }
  return r
}
test('目录只揭示标题，搜索按相关性排序，按需返回原行', () => {
  const titles = query(task,'index',[])
  assert.equal(titles.total,3)
  assert.ok(!JSON.stringify(titles).includes('另有例外'))
  assert.match(query(task,'search',['上线 例外']).entries[0],/D1.2/)
  assert.equal(query(task,'read',['D1.2']).content,'3  ## 上线\n4  上线前核对展台编号。')
  assert.throws(() => query(task,'read',['../file']))
  assert.throws(() => query(task,'index',['0']))
})
test('长文分页、代码围栏、长行与同名文档隔离',async () => {
  const t = await createTask(scope,[...docs,{ name:'规则.md',text:'~~~\n# code\n~~~\n' + '字'.repeat(5000) + '\n' + '# 段\n文\n'.repeat(25) }])
  const index = sections(t)
  assert.equal(index[3].title,'正文')
  assert.equal(index[5].start,4)
  assert.ok(index.every(s => s.lines.join('').length <= 2400))
  assert.equal(query(t,'index',['2']).entries.length,12)
  assert.ok(query(t,'search',['code']).entries[0].startsWith('D2.1'))
})
test('内容、基准版、任务模式和检查范围固定，包变动被拒绝',async () => {
  await verifyTask(task)
  await assert.rejects(verifyTask({...task,goal:'改动'}))
  await assert.rejects(verifyTask({...task,docs:[{...docs[0],text:'替换'}]}))
  await assert.rejects(createTask(scope,[]))
  await assert.rejects(createTask(scope,[{name:'a',text:'x'.repeat(1000001)}]))
  await assert.rejects(createTask({...scope,criteria:['同项','同项']},docs))
  for (const key of ['board','id','node','base','mode','protocol']) assert.throws(() => validate(task,{...result(task),[key]:'x'}))
})
test('逐行引用校验、拒绝越界和模板外字段，输出带范围和复验的 Markdown',() => {
  const raw = result(task)
  const report = validate(task,raw)
  assert.equal(report.cited,1)
  const md = reportText(report)
  for (const term of ['D1.2 L4','上线前核对展台编号','复验','1 / 3','待检查']) assert.ok(md.includes(term))
  assert.ok(!md.includes('<b>'))
  for (const patch of [{line:3},{section:'D1.3'},{quote:'杜撰'},{line:'4'},{write:true}]) {
    const r = result(task)
    Object.assign(r.checks[0].refs[0],patch)
    assert.throws(() => validate(task,r))
  }
  assert.throws(() => validate(task,{...raw,apply:true}))
  assert.throws(() => validate(task,{...raw,checks:[]}))
  assert.throws(() => parseResult('not json'))
})
test('自定义检查清单必须按序完整答复，无依据项不可标符合', async () => {
  const t = await createTask({...scope,criteria:['先确认','再执行']},docs)
  const r = result(t)
  assert.throws(() => validate(t,{...r,checks:r.checks.slice(1)}))
  assert.throws(() => validate(t,{...r,checks:[...r.checks].reverse()}))
  r.checks[1].refs = []
  r.gaps = ['执行记录缺失']
  assert.throws(() => validate(t,r))
  r.checks[1].status = '待核实'
  assert.equal(validate(t,r).checks[1].refs.length,0)
})
test('文档问答可只交缺口，不假造覆盖',async () => {
  const t = await createTask({...scope,mode:'read'},docs)
  assert.equal(validate(t,result(t)).checks[0].status,undefined)
  const r = validate(t,{...result(t),checks:[],gaps:['测试记录缺失']})
  assert.equal(r.cited,0)
  assert.equal(r.total,3)
})
test('按问题看文档问答，摘读保留资料名和行号，只有缺口时不补判断',async () => {
  const t = await createTask({...scope,mode:'read'},docs)
  const read = reportReading(validate(t,result(t)))
  assert.equal(outcome(read)[0].status,'摘读')
  assert.equal(read.parts[0].refs[0].from,'规则.md · L4')
  assert.equal(read.parts[0].answer,'上线前要核对编号')
  const missing = reportReading(validate(t,{...result(t),checks:[],gaps:['未取得记录']}))
  assert.deepEqual(outcome(missing),[])
  assert.deepEqual(missing.gaps,['未取得记录'])
})
test('存档不修改正文、审阅状态和提案，限版本、节点并可撤销',() => {
  const b = initialBoards()[0]
  const request = { board:b.id,target:'publish',token:'a',base:0,reason:'',change:{action:'存档报告',report:validate(task,result(task))} }
  const next = apply(b,request)
  assert.deepEqual(item(next,'publish'),item(b,'publish'))
  assert.equal(next.log[0].report.id,task.id)
  assert.throws(() => apply(b,{...request,target:'plan'}))
  assert.throws(() => apply(next,{...request,token:'b'}),Conflict)
  const undone = apply(next,{...request,token:'c',base:1,change:{action:'撤销'}})
  assert.equal(undone.log.at(-1).undo,1)
  assert.deepEqual(undone.items,b.items)
})
test('本机任务码仅允许按段查阅和提交，发起窗口独享接收、关闭权限，过期失效',async () => {
  let now = 10
  const {run} = bridge(() => now)
  const {key,owner,until} = await run({command:'start',task})
  assert.equal((await run({command:'index',key})).total,3)
  assert.ok(!(await run({command:'index',key})).docs)
  for (const command of ['pull','stop','apply']) await assert.rejects(run({command,key}))
  const raw = JSON.stringify(result(task))
  await assert.rejects(run({command:'submit',key,raw:'{}'}))
  assert.ok((await run({command:'submit',key,raw})).submitted)
  assert.equal((await run({command:'pull',key,owner})).raw,raw)
  await assert.rejects(run({command:'submit',key,raw:raw+' '}))
  await run({command:'stop',key,owner})
  await assert.rejects(run({command:'index',key}))
  const later = await run({command:'start',task})
  now = until
  await assert.rejects(run({command:'index',key:later.key}))
})
test('CLI 可脱离浏览器给显式文档建包，缺少路径时返回非零',() => {
  const cli = (...args) => spawnSync(process.execPath,['agent.mjs',...args],{encoding:'utf8'})
  const packaged = cli('pack','read','怎么验收？','PLAN.md')
  assert.equal(packaged.status,0)
  assert.equal(JSON.parse(packaged.stdout).docs.length,1)
  assert.notEqual(cli('index').status,0)
})
