import { directoryOf, projectScope, hasBuiltinIndex } from '../project/v2-project.ts'
import { clean, item, pathOf, reserved, pending, uuid, type Batch, type Board, type Item, type Plan } from './desk-data.ts'

// Group zero is indivisible. Positive group numbers identify individual extras.
// An extra with step zero belongs directly to the feature.
export const iterations: Plan[] = [
  {key:'v2-review-1',target:'review',before:'按功能、串行流程或额外处理选范围',
    title:'分层确认改图',why:'整段流程一起看，额外处理可以留到下次。',
    label:'分批确认主流程和额外处理',
    steps:['选择功能和改动范围','对照原图与预确认图','最终确认，写入一版'],
    extras:[{step:1,text:'未选的额外处理留待下次'},{step:3,text:'其他窗口已保存时，重新预确认'}]},
  {key:'v2-restore-1',target:'restore',before:'恢复窗口组合，拦截时在本页切换',
    title:'恢复窗口组合',why:'先匹配已有窗口，只补开缺少的窗口。',
    label:'恢复上次的窗口组合',
    steps:['读取窗口组合','匹配并复用已有窗口','补开缺少的窗口'],
    extras:[{step:2,text:'已有窗口正在编辑时，保留草稿并跳过定位'},{step:0,text:'新窗口被拦截时，在本页提供切换入口'}]}
]
export type SourceHint = {path:string,direct:boolean,reason:string}
// Review candidates for the two bundled iterations, indexed by selectable group.
// These are not implementation bindings and never become part of the saved plan.
const candidates = new Map<string,[number,string,string][]>([
  ['v2-restore-1',[
    [0,'src/mod/windows/desk-sync.ts','匹配、复用与补开窗口'],
    [1,'src/app/desk.ts','编辑时跳过窗口定位'],
    [2,'src/mod/windows/desk-windows.ts','拦截后在本页切换']
  ]],
  ['v2-review-1',[
    [0,'src/mod/decisions/comparison.ts','对照改图效果'],
    [0,'src/core/board/desk-store.ts','写入新版本'],
    [1,'src/core/board/preconfirm.ts','保留未选的例外'],
    [2,'src/app/desk.ts','其他窗口保存后退出旧预览']
  ]]
])

export function sourceHints(b:Board,nodes:Item[],batch?:Batch):SourceHint[] {
  if (batch && !batch.pick.length) return []
  const paths = new Map<string,SourceHint>()
  function add(path:string,direct:boolean,reason:string) {
    if (!paths.has(path) || (direct && !paths.get(path)!.direct)) paths.set(path,{path,direct,reason})
  }
  for (const n of nodes) {
    const path = pathOf(b,n)
    const owner = path.findLast(x=>x.files?.length)
    if (owner) for (const link of owner.files!) {
      add(link.file,owner.id===n.id,owner.id===n.id?link.symbol:'沿用上级 · '+owner.label)
      for (const test of link.tests) add(test,false,'关联测试 · '+link.symbol)
    }
    if (!hasBuiltinIndex(b)) continue
    const {check,group} = projectScope(path)
    if (check) {
      const direct = check[0]===n.id
      add(check[2],direct,direct ? check[3] : '沿用上级 · '+path.find(x=>x.id===check[0])!.label)
    } else if (group) {
      add(directoryOf(group),false,'模块目录 · '+group.label)
    } else if (n.id==='business') add('src/mod/',false,'业务模块目录')
  }
  if (batch && hasBuiltinIndex(b)) for (const [id,file,why] of candidates.get(batch.plan.key) ?? []) {
    if (batch.pick.includes(id)) add(file,false,why)
  }
  return [...paths.values()].sort((a,b)=>Number(b.direct)-Number(a.direct))
}

export function groups(plan:Plan) {
  return [...(plan.steps.length || plan.label ? [0]:[]), ...plan.extras.map((_,i)=>i+1)]
}
export function groupName(p:Plan,i:number) {
  return i ? p.extras[i-1]!.text : '串行流程 · '+p.steps.length+' 步'
}
export function decisions(b:Board,p:Plan) {
  const undone = new Set(b.log.map(e=>e.undo))
  const saved = new Map<number,'已拒绝'|'已生效'>()
  for (const e of b.log) if (e.batch?.plan.key===p.key && !undone.has(e.revision)) {
    for (const i of e.batch.pick) saved.set(i,e.action==='分层拒绝'?'已拒绝':'已生效')
  }
  return saved
}
export function remaining(b:Board,p:Plan) {
  const saved = decisions(b,p)
  return groups(p).filter(i=>!saved.has(i))
}
// Rejected steps can never receive an exception. Show the full set before committing it.
export function rejectionScope(b:Board,{plan,pick}:Batch) {
  return remaining(b,plan).filter(i=>pick.includes(i) || (pick.includes(0) && !!plan.extras[i-1]?.step))
}
// A saved batch still owns its original wording after a template update.
function matchesBase(n:Item|undefined,p:Plan) {
  return n && (n.label===p.before || (n.id==='review' && !n.state &&
    p.before==='逐条审阅建议，保留讨论' && n.label===iterations[0]!.before))
}
export function waiting(b:Board, drafts:Plan[]=[]) {
  if (b.id!=='v2') return []
  const plans = new Map<string,Plan>()
  for (const p of [...iterations,...drafts]) if (matchesBase(item(b,p.target),p)) plans.set(p.key,p)
  for (const e of b.log) if (e.batch && item(b,e.focus)) plans.set(e.batch.plan.key,e.batch.plan)
  return [...plans.values()].filter(p=>remaining(b,p).length)
}
function checkShape(p:Plan) {
  clean(p.key); clean(p.title,100); clean(p.why,800)
  if (p.label!==undefined) clean(p.label,300)
  if (!Array.isArray(p.steps) || !Array.isArray(p.extras) || p.steps.length>30 || p.extras.length>30 ||
      !(p.steps.length+p.extras.length)) throw Error('请填写流程或额外处理，每类最多 30 条')
  for (const step of p.steps) clean(step,180)
  for (const x of p.extras) {
    if (!x || !Number.isInteger(x.step) || x.step<0 || x.step>p.steps.length ||
        Object.keys(x).some(k=>!['step','text'].includes(k))) throw Error('额外处理需关联有效步骤，0 表示整个功能')
    clean(x.text,180)
  }
}
export function parsePlan(b:Board,n:Item,raw:string):Plan {
  const data = JSON.parse(raw)
  if (b.id!=='v2' || data?.board!==b.id || data.node!==n.id || data.base!==b.revision ||
      Object.keys(data).some(k=>!['board','node','base','title','why','steps','extras'].includes(k)))
    throw Error('请核对项目、节点、版本和返回字段')
  const plan = {key:uuid(),target:n.id,before:n.label,title:data.title,why:data.why,steps:data.steps,extras:data.extras}
  checkShape(plan)
  return plan
}
function checkBatch(b:Board,n:Item,{plan:p,pick}:Batch) {
  checkShape(p)
  if (b.id!=='v2' || n.id!==p.target || n.locked || pending(n)) throw Error('请核对功能范围并先处理原有建议')
  const prior = b.log.find(e=>e.batch?.plan.key===p.key)?.batch?.plan ?? iterations.find(i=>i.key===p.key)
  if (prior && JSON.stringify(prior)!==JSON.stringify(p)) throw Error('本次方案与原方案不符')
  const left = remaining(b,p)
  if (!pick.length || new Set(pick).size!==pick.length || pick.some(i=>!left.includes(i))) throw Error('请选择还未确认的范围')
  return left
}
export function rejectPlan(b:Board,n:Item,batch:Batch) {
  checkBatch(b,n,batch)
  if (rejectionScope(b,batch).length!==batch.pick.length) throw Error('请一并拒绝依赖这段流程的额外处理')
  return {before:[],after:[]}
}
export function mergePlan(b:Board,n:Item,batch:Batch) {
  const left = checkBatch(b,n,batch)
  const {plan:p,pick} = batch
  const main = pick.includes(0)
  if (left.includes(0) && p.label && !matchesBase(n,p)) throw Error('原文已变，请按当前内容重新编排')
  const before:Item[] = [], after:Item[] = []
  const hidden = reserved(b)
  function append(id:string,parent:string,label:string) {
    if (hidden.has(id) || item(b,id) || b.items.length+hidden.size>=600) throw Error('节点已存在或已到 600 项上限')
    const child = {id,parent,label}
    b.items.push(child)
    after.push(child)
  }
  if (main && p.label) {
    before.push(structuredClone(n))
    n.label = p.label
    n.state = '修改'
    after.push(n)
  }
  const stepId = (i:number)=>p.key+'-s'+i
  if (main) p.steps.forEach((s,i)=>append(stepId(i+1),n.id,String(i+1).padStart(2,'0')+' · '+s.trim()))
  p.extras.forEach(({step,text},i)=>{
    if (!pick.includes(i+1)) return
    if (step && hidden.has(stepId(step))) throw Error('请先在记录中恢复依赖的步骤')
    const parent = step ? item(b,stepId(step)) : n
    if (!parent || parent.locked || (step && (parent.parent!==n.id || (!main && left.includes(0)))))
      throw Error('请先确认依赖的串行流程')
    append(p.key+'-e'+i,parent.id,'例外 · '+text.trim())
  })
  return {before,after}
}
