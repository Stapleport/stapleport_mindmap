import maps from './maps.json' with { type: 'json' }
import type { RuleId } from '../project/rules.ts'
import type { Report } from '../audit/audit-report.ts'
import { mapTitles, purposeMap, viewMap, projectItems, projectRelations, type Verification } from '../project/v2-project.ts'

export type Proposal = { title: string, text: string, why: string, example: string, basis: string, base: number }
export type Portal = { kind:'child'|'reference', map:string, target:string }
export type Binding = { node:string, file:string, symbol:string, tests:string[] }
export type Item = {
  files?: Binding[]
  links?: Portal[]
  verification?: Verification
  id: string, parent?: string, label: string, locked?: boolean, zone?: string,
  proposal?: Proposal, state?: '采纳' | '暂缓' | '驳回' | '修改' | '待复核',
  rule?: RuleId, notes?: string[], evidence?: { path: string, excerpt: string, digest: string }
}
export type Plan = {
  key:string, target:string, before:string, title:string, why:string, label?:string,
  steps:string[], extras:{step:number,text:string}[]
}
export type Batch = {plan:Plan, pick:number[]}
export type Branch = {path:Pick<Item,'id'|'label'>[],nodes:Item[]}
export type Entry = {
  branch?: Branch
  archive?: number
  batch?: Batch
  report?: Report
  token: string, focus: string, base: number, revision: number, time: number, action: string,
  actor: string, reason: string, before: Item[], after: Item[], undo?: number
}
type Relation = { from:string, to:string, why:string }
type MapNode = { id:string, label:string, children:MapNode[], locked?:true, notes?:string[] }
export type Board = {
  space?: { group:string, id:string, key:string, root:string }
  relations?: Relation[]
  order?: string[]
  id: string, question: string, revision: number, items: Item[], log: Entry[],
  snapshot?: { original: unknown, report: string, key?: string, omitted?: string[] }
}
export const uuid = () => crypto.randomUUID()
export const root = (board: Board) => board.items[0]!
export const item = (board: Board, id: string) => board.items.find(n => n.id === id)
export const children = (board: Board, id: string) => board.items.filter(n => n.parent === id)
export const pending = (n: Item) => n.state === '待复核' || (!!n.proposal && n.state !== '采纳' && n.state !== '驳回' && n.state !== '修改')
export function pathOf(board: Board, n: Item): Item[] {
  return n.parent ? [...pathOf(board, item(board, n.parent)!), n] : [n]
}
export function branchOf(board:Board,n:Item):Branch {
  const path = pathOf(board,n).slice(0,-1).map(({id,label})=>({id,label}))
  const nodes:Item[] = []
  function visit(x:Item) {
    nodes.push(x)
    for (const child of children(board,x.id)) visit(child)
  }
  visit(n)
  return {path,nodes}
}
// The log owns the snapshots. Undoing a restore makes its original archive active again.
export function archives(board:Board) {
  const inactive = new Set(board.log.map(e=>e.undo))
  for (const e of board.log) if (e.archive && !inactive.has(e.revision)) inactive.add(e.archive)
  return board.log.filter((e):e is Entry & {branch:Branch} =>
    e.action==='归档' && !!e.branch && !inactive.has(e.revision))
}
export function reserved(board:Board) {
  return new Set(archives(board).flatMap(e=>e.branch.nodes.map(n=>n.id)))
}
export function clean(value: unknown, limit = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) throw Error('请填写 1 到 ' + limit + ' 个字符')
  return value.trim()
}
function proposal(title: string, text: string, why: string, example: string, basis: string): Proposal {
  return { title, text, why, example, basis, base: 0 }
}
function create(id: string, question: string, items: Item[]): Board {
  return { id, question, revision: 0, items, log: [] }
}
export function outline(question: string, body: string) {
  const items: Item[] = [{ id: 'root', label: clean(question, 100) }]
  const parents = ['root']
  for (const raw of body.split('\n').filter(l => l.trim())) {
    const depth = Math.floor(raw.replaceAll('\t', '  ').match(/^ */)![0].length / 2)
    if (depth > 15 || !parents[depth]) throw Error('请逐级缩进，每级用两个空格')
    const id = uuid()
    items.push({ id, parent: parents[depth], label: clean(raw.trim().replace(/^[-*] /, '')) })
    parents.splice(depth + 1, Infinity, id)
    if (items.length > 600) throw Error('单次大纲最多 600 项')
  }
  return create(uuid(), items[0]!.label, items)
}

function agreement() {
  return create('agreement', '星湾书展网站上线前要检查什么？', [
    { id: 'root', label: '书展网站上线检查' },
    { id: 'plan', label: '准备场馆信息', parent: 'root' },
    { id: 'goal', label: '列出展区和展台', parent: 'plan' },
    { id: 'scope', label: '选择首批上线的展区', parent: 'plan', proposal: proposal('先展示哪些展区？','先展示已有平面图的展区','没有平面图时，读者无法根据展台编号找到位置。','插画展区已有平面图，摄影展区仍在调整展台。','虚构的书展筹备清单列出了各展区的准备进度。') },
    { id: 'work', label: '预览网站', parent: 'root' },
    { id: 'local', label: '测试展台搜索', parent: 'work' },
    { id: 'publish', label: '确定上线条件', parent: 'work', proposal: proposal('怎样算准备好了？','上线前核对展台编号','临时移动的展台可能仍显示旧位置。','海风书店从东厅移到西厅后，用店名搜索应显示西厅的新展台。','模拟布展图与搜索结果中的编号应当一致。') },
    { id: 'ops', label: '检查入口指引', parent: 'work' },
    { id: 'finish', label: '开幕后复查', parent: 'root' },
    { id: 'changes', label: '跟进展台位置变更', parent: 'finish' },
    { id: 'verify', label: '查看读者反馈', parent: 'finish', proposal: proposal('怎样整理找路反馈？','按展馆归类找路问题','按位置汇总后，能看出哪些路口容易走错。','两位读者在西厅绕了一圈才找到自助柜，可以在入口补上路标。','书展示例中的反馈只记录位置和问题。') }
  ])
}
function conflict() {
  return create('conflict', '两个窗口同时编辑，怎样保住两份修改？', [
    { id: 'root', label: '并行编辑' },
    { id: 'draft', parent: 'root', label: '开始起草' },
    { id: 'original', parent: 'draft', label: '保留原始版本', rule: 'original' },
    { id: 'write', parent: 'root', label: '点击保存' },
    { id: 'next', parent: 'write', label: '版本一致才写入', rule: 'next-version' },
    { id: 'guard', parent: 'write', label: '提交前提示版本变化', rule: 'no-overwrite', proposal: proposal('提示一下就够了吗？','拒绝旧稿覆盖新版','提示可能被跳过，保存端也必须核对版本。','两个窗口都从第 3 版起草。甲先保存为第 4 版，乙再保存时应被拦下。','保存端 v1 的 saveDraft 在写入前校验基准版本。') },
    { id: 'help', parent: 'root', label: '发生冲突' },
    { id: 'copies', parent: 'help', label: '提示保存失败', rule: 'both-copies', proposal: proposal('冲突时让谁决定？','同时展示两稿，由人合并','直接用新版替换编辑框也会丢掉本地输入。','甲改了标题，乙改了正文。乙能看到两份内容，再决定如何合并。','编辑端 showConflict 返回两份文字，长期存储仍待核实。') },
    { id: 'retry', parent: 'help', label: '失败后恢复输入', rule: 'recovery' }
  ])
}

type Dict = Record<string, unknown>
const record = (x: unknown): x is Dict => !!x && typeof x === 'object' && !Array.isArray(x)
// The portable tree has no camera, style, layout or workbench state.
export function mapDocument(board:Board) {
  const ids = new Set<string>()
  function visit(n:Item):MapNode {
    ids.add(n.id)
    return {id:n.id,label:n.label,...(n.locked ? {locked:true as const} : {}),
      ...(n.notes?.length ? {notes:[...n.notes]} : {}),children:children(board,n.id).map(visit)}
  }
  const tree = visit(root(board))
  const relations = (board.relations ?? []).filter(r=>ids.has(r.from) && ids.has(r.to))
    .map(({from,to,why})=>({from,to,why}))
  return {format:'mindmap/1',root:tree,relations}
}

export function snapshot(data: unknown, key?: string): Board {
  if (!record(data)) throw Error('需要含 label 和 children 的 JSON 树')
  const items: Item[] = []
  const portable = data.format==='mindmap/1'
  const ids = new Set<string>()
  const extra = new Set<string>()
  if ('root' in data) {
    for (const k of Object.keys(data)) if (!(portable ? ['root','format','relations'] : ['root','target','branch','ts']).includes(k)) extra.add(k)
  }
  let summaries = 0, links = 0, rejected = 0
  function visit(raw: unknown, id: string, parent?: Item, depth = 0) {
    if (!record(raw) || !Array.isArray(raw.children) || depth > 30 || items.length >= 600) throw Error('树结构不完整或超过 600 项、30 层')
    const label = clean(raw.label, 300)
    if (label !== raw.label) throw Error('节点有首尾空白，已停止导入以保留原文')
    if (portable) {
      if (typeof raw.id!=='string' || !/^[a-zA-Z0-9_.:/-]{1,200}$/.test(raw.id) || ids.has(raw.id))
        throw Error('节点编号无效或重复')
      id = raw.id
      ids.add(id)
    }
    const n: Item = { id, parent: parent?.id, label }
    if (portable && raw.notes!==undefined) {
      if (!Array.isArray(raw.notes)) throw Error('备注需要使用文字数组')
      n.notes = raw.notes.map(note=>clean(note,2000))
    }
    if (raw.zone !== undefined) {
      if (raw.zone !== 'pending' && raw.zone !== 'confirmed') throw Error('无法识别原图的保护标记')
      n.zone = raw.zone
    }
    if (portable && raw.locked!==undefined && typeof raw.locked!=='boolean') throw Error('保护标记无效')
    n.locked = parent?.locked || n.zone === 'confirmed' || (portable && raw.locked===true)
    for (const k of Object.keys(raw)) {
      if (['label','children','level','zone','vtext','wrap','grade'].includes(k)) continue
      if (portable && ['id','locked','notes'].includes(k)) continue
      if (k === 'summaries') summaries++
      else if (['links','linkTo','linkRefs'].includes(k)) links++
      else if (k === 'hidden') rejected++
      else extra.add(k)
    }
    items.push(n)
    raw.children.forEach((child, i) => visit(child, id + '/' + i, n, depth + 1))
  }
  visit(data.root ?? data, '0')
  const board = create(key ?? uuid(), items[0]!.label, items)
  if (portable) {
    const links = data.relations ?? []
    if (!Array.isArray(links)) throw Error('关联需要使用数组')
    const pairs = new Set<string>()
    board.relations = links.map(link=>{
      if (!record(link) || typeof link.from!=='string' || typeof link.to!=='string' ||
          !ids.has(link.from) || !ids.has(link.to) || link.from===link.to) throw Error('关联必须指向图中两个不同节点')
      const pair = [link.from,link.to].sort().join('|')
      if (pairs.has(pair)) throw Error('关联重复')
      pairs.add(pair)
      return {from:link.from,to:link.to,why:clean(link.why,2000)}
    })
  }
  const blocked = summaries || links || rejected || extra.size
  if (blocked) for (const n of items) n.locked = true
  const report = '原图 ' + items.length + ' 个节点 · ' + (board.relations?.length ?? 0) + ' 条关联。' +
    (blocked ? '有未还原的语义，整份只读。其他字段 ' + ([...extra].join('、') || '无') : '保留原文、顺序和只读权限。')
  board.snapshot = { original: data, key, report }
  return board
}
const projectQuestion = '从需求找到代码，预览改动，再决定确认、拒绝或归档。'
// Only replace wording shipped in earlier templates. Logs and archive snapshots
// keep the exact text seen at the time of each decision.
const originalLabels:Record<string,string[]> = {
  reading:['读懂问题'], engineering:['追到代码','工程追溯'], audit:['让 AI 核验','Agent 审计'],
  decisions:['讨论与定案','修改与确认'], windows:['多窗口对照'], delivery:['导入与交付'],
  'desktop-plan':['Windows / macOS 先用浏览器与 SSH，原生窗口后续接入'],
  protocol:['审计协议'], compose:['装配各模块，共用选中节点'], revision:['按基准版本写入变更记录','按基准版本写入本机，拦截过期草稿'],
  trace:['对照样本工程的两版实现'], review:['逐条审阅建议，保留讨论'],
  conflicts:['拒绝旧版本覆盖新稿'], commit:['事务保存后回读记录']
}
export const previousNames = new Map([
  ['v2-guide',['V2 工程总图']],
  [purposeMap,['脑图工具 V2 主旨','项目主旨']],
  [viewMap,['V2 脑图视图设计','视图设计']],
  ['v2',['脑图工具 V2','工程迭代','V2 迭代图']]
])
const oldEntries = new Map([
  ['purpose',[purposeMap,'项目主旨',mapTitles[purposeMap],'0']],
  ['design',[viewMap,'视图设计',mapTitles[viewMap],'0']],
  ['iteration',['v2','工程迭代',mapTitles.v2,'root']],
  ['review',['v2','改图与确认','改图、确认与归档','decisions']]
])
function upgradeTitles(board:Board):Board {
  const old = previousNames.get(board.id)?.[0]
  if (board.space || !old) return board
  const title = mapTitles[board.id as keyof typeof mapTitles]
  const items = board.items.map(n=>{
    if (n.state || n.proposal || n.verification) return n
    if (n===root(board) && n.label===old) return {...n,label:title}
    if (board.id!=='v2-guide' || n.links?.length!==1) return n
    const entry = oldEntries.get(n.id)
    const link = n.links[0]!
    if (!entry || link.map!==entry[0] || n.label!==entry[1] || link.target!==entry[3] ||
        link.kind!==(n.id==='review'?'reference':'child')) return n
    return {...n,label:entry[2]!}
  })
  const question = board.question===old ? items[0]!.label : board.question
  return question===board.question && items.every((n,i)=>n===board.items[i]) ? board : {...board,items,question}
}
export function upgradeProject(board:Board):Board {
  board = upgradeTitles(board)
  if (board.id!=='v2') return board
  const missing=projectRelations.filter(r=>!board.relations?.some(old=>old.from===r.from && old.to===r.to))
  if (missing.length) board={...board,relations:[...board.relations??[],...missing]}
  const existing = new Map(board.items.map(n=>[n.id,n]))
  const hidden = reserved(board)
  const question = ['这次改什么，怎样知道改对了？','总体架构如何支撑业务模块，具体实现在哪里？'].includes(board.question)
    ? projectQuestion : board.question
  const items:Item[] = []
  const seed:Item[] = projectItems()
  for (const n of seed) {
    if (n.parent && hidden.has(n.parent)) hidden.add(n.id)
    if (hidden.has(n.id)) continue
    const old = existing.get(n.id)
    existing.delete(n.id)
    if (!old) { items.push(n); continue }
    const rename = originalLabels[n.id]?.includes(old.label) && !old.state && !old.proposal && !old.verification && !old.locked
    items.push(rename || old.parent!==n.parent ? {...old,parent:n.parent,label:rename?n.label:old.label} : old)
  }
  items.push(...existing.values())
  if (question===board.question && items.length===board.items.length && items.every((n,i)=>n===board.items[i])) return board
  return {...board,items,question}
}
export function contentView(board: Board): Board {
  board = upgradeProject(board)
  const source = board.snapshot
  if (!source || source.omitted) return board
  const top = root(board).id
  const groups = new Set<string>()
  for (const n of children(board,top)) {
    if (n.zone === 'pending' && n.label === '待定区') groups.add(n.id)
    if (n.zone !== 'confirmed' || n.label !== '确定区') continue
    groups.add(n.id)
    const [first,second] = children(board,n.id)
    if (first?.label === '定制' && second?.label === '常规') {
      groups.add(first.id)
      groups.add(second.id)
    }
  }
  const skipped = new Map<string,string>()
  const items: Item[] = []
  for (const n of board.items) {
    const parent = n.parent && (skipped.get(n.parent) ?? n.parent)
    if (parent && groups.has(n.id) && !n.state && !n.proposal && !n.notes?.length && !n.evidence &&
        !board.log.some(e => e.focus === n.id && e.report)) {
      skipped.set(n.id,parent)
    } else items.push(parent === n.parent ? n : { ...n, parent })
  }
  const report = source.report.startsWith('原图 ') ? source.report : snapshot(source.original,board.id).snapshot!.report
  const summary = skipped.size ? '当前显示 ' + items.length + ' 个节点，略去 ' + skipped.size + ' 个旧版目录。' : ''
  // A preview uses visible parents. Keep the stored snapshot and its raw parent IDs intact.
  const log = skipped.size && board.log.some(e=>e.branch) ? board.log.map(e=>{
    if (!e.branch) return e
    const {path,nodes} = e.branch
    const parent = skipped.get(nodes[0]!.parent ?? '')
    return {...e,branch:{path:path.filter(n=>!skipped.has(n.id)),
      nodes:parent ? [{...nodes[0]!,parent},...nodes.slice(1)] : nodes}}
  }) : board.log
  return { ...board, items, log, snapshot:{ ...source, omitted:[...skipped.keys()], report:summary + report } }
}
export function initialBoards() {
  return [agreement(), conflict(), ...maps.map(map => upgradeTitles(snapshot(map, map.target))),
    { ...create('v2',projectQuestion,projectItems()), relations:projectRelations }]
}

export function task(board: Board, n: Item) {
  return ['请针对以下节点给出一条文字修改建议。只返回一份 JSON，保持 id、node 和 base 不变。不要执行任何操作。',
    '问题 · ' + board.question, '路径 · ' + pathOf(board, n).map(m => m.label).join(' / '),
    '下级 · ' + (children(board,n.id).map(x => x.label).join(' / ') || '无'),
    '讨论 · ' + (n.notes?.join(' / ') || '无'), '相关依据 · ' + (n.evidence?.excerpt || n.proposal?.basis || '请注明待核实的部分'),
    JSON.stringify({ id: board.id, node: n.id, base: board.revision, title: '待决定的问题', text: '建议写入的短句', why: '理由', example: '场景', basis: '核对依据和未知项' }, null, 2)
  ].join('\n\n')
}
export function parseProposal(board: Board, n: Item, text: string) {
  const raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/, ''))
  if (!record(raw) || raw.id !== board.id || raw.node !== n.id || raw.base !== board.revision) throw Error('提案不属于当前节点或版本已更新，请重新获取任务')
  const fields = ['id','node','base','title','text','why','example','basis']
  if (Object.keys(raw).some(k => !fields.includes(k))) throw Error('只能提交改字建议，请移除任务模板外的字段')
  const p = { ...proposal(clean(raw.title), clean(raw.text), clean(raw.why, 800), clean(raw.example, 800), clean(raw.basis, 800)), base: board.revision }
  if (board.log.some(e => e.action === '驳回' && e.focus === n.id && e.after[0]?.proposal?.text === p.text && !board.log.some(y => y.undo === e.revision))) throw Error('这条建议已驳回，请核对决定记录')
  return p
}
export function markdown(board: Board) {
  const title = root(board).label
  const lines = ['# ' + title, '', ...(board.question===title ? [] : [board.question,'']), '本机副本 · 第 ' + board.revision + ' 版。仅记录内容，不授予操作权限。', '']
  function visit(n: Item, indent: string) {
    lines.push(indent + '- ' + n.label.replaceAll('\n', ' ') + (pending(n) ? '（待讨论）' : n.state ? '（' + n.state + '）' : ''))
    for (const child of children(board, n.id)) visit(child, indent + '  ')
  }
  visit(root(board), '')
  lines.push('', '## 待决定的问题', '')
  for (const n of board.items.filter(pending)) lines.push('- ' + n.label + ' → ' + (n.proposal?.text || '复核依据'))
  lines.push('', '## 记录', '')
  for (const e of board.log) {
    const title = e.batch?.plan.title ?? e.branch?.nodes[0]?.label ?? e.after[0]?.label ?? e.before[0]?.label ?? item(board,e.focus)?.label ?? e.focus
    lines.push('- v' + e.revision + ' ' + e.actor + ' · ' + e.action + (e.undo?' v'+e.undo:'') + ' · ' + title + ' ' + e.reason)
    if (e.branch) {
      const {path,nodes} = e.branch
      lines.push('  - 原路径 · '+[...path,nodes[0]!].map(n=>n.label).join(' › '))
      const depths = new Map<string,number>()
      for (const n of nodes) {
        const depth = (depths.get(n.parent ?? '') ?? -1)+1
        depths.set(n.id,depth)
        const prefix = '  '.repeat(depth+1)
        lines.push(prefix+'- '+n.label)
        if (n.proposal) lines.push(prefix+'  - 建议 · '+n.proposal.text)
        for (const note of n.notes ?? []) lines.push(prefix+'  - 备注 · '+note)
      }
    }
    if (e.batch) {
      const {plan,pick} = e.batch
      for (const i of pick) lines.push('  - '+(i ? plan.extras[i-1]!.text : [plan.label,...plan.steps].filter(Boolean).join(' → ')))
    }
  }
  return lines.join('\n')
}
