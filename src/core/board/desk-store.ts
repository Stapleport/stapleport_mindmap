import { request, remote, RemoteError } from './remote.ts'
import { checkedBinding, edges, group, homeOf, validateLinks, localSeeds } from './workspace.ts'
import { item, clean, archives, branchOf, reserved, upgradeProject, contentView, pending, type Board, type Item, type Entry, type Proposal } from './desk-data.ts'
import { mergePlan, rejectPlan } from './preconfirm.ts'
import type { Batch } from './desk-data.ts'
import type { Report } from '../audit/audit-report.ts'

export type Change =
  | ({action:'分层确认'|'分层拒绝'} & Batch)
  | { action:'验收', result:'通过'|'偏差', note:string, sources:Record<string,string> }
  | { action: '存档报告', report: Report }
  | { action: '采纳' | '修改' | '委托改字' | '讨论', text: string }
  | { action: '暂缓' | '驳回' | '撤销' }
  | { action: '归档' }
  | { action: '恢复归档', revision:number }
  | { action: '新增', text: string, id: string }
  | { action:'关联脑图', links:NonNullable<Item['links']>, child?:Board }
  | { action:'绑定文件', files:NonNullable<Item['files']> }
  | { action: '提案', proposal: Proposal }
  | { action: '依据', evidence?: Item['evidence'] }
export type Request = { token: string, board: string, target: string, base: number, reason: string, change: Change }
export type Grant = { session: string, board: string, nodes: string[] }
export class Conflict extends Error {
  latest: Board
  constructor(latest: Board) {
    super('另一窗口已保存。请核对新版和本窗草稿。')
    this.latest = contentView(latest)
  }
}
export function undoable(board: Board) {
  const undone = new Set(board.log.map(e => e.undo))
  return board.log.findLast(e => !e.undo && !undone.has(e.revision))
}
function park(board:Board,n:Item) {
  const branch = branchOf(board,n)
  if (!n.parent) throw Error('根节点不能归档')
  if (branch.nodes.some(x=>x.locked)) throw Error('分支包含只读节点，不能归档')
  const hidden = reserved(board)
  const active = board.items.map(x=>x.id)
  // Keep slots for parked siblings even if their branches return in a different order.
  const known = new Set([...active,...hidden])
  board.order = [...new Set([...(board.order ?? []).filter(id=>known.has(id)),...active])]
  const ids = new Set(branch.nodes.map(x=>x.id))
  board.items = board.items.filter(x=>!ids.has(x.id))
  return branch
}
function restore(board:Board,id:string,revision:number) {
  const entry = archives(board).find(e=>e.revision===revision && e.focus===id)
  if (!entry) throw Error('归档记录已失效')
  const nodes = entry.branch.nodes
  const parent = item(board,nodes[0]!.parent!)
  if (!parent || parent.locked) throw Error('请先恢复上级分支')
  if (nodes.some(n=>item(board,n.id))) throw Error('原位置已有同一节点')
  const rank = new Map(board.order?.map((id,i)=>[id,i]))
  board.items.push(...structuredClone(nodes))
  board.items.sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity))
  if (archives(board).length===1) delete board.order
}
export function apply(prev: Board, r: Request, session?: string, grant?: Grant): Board {
  prev = upgradeProject(prev)
  if (r.board !== prev.id) throw Error('当前脑图不匹配')
  const repeated = prev.log.find(e => e.token === r.token)
  if (repeated) {
    if (repeated.focus !== r.target || repeated.action !== r.change.action || repeated.base !== r.base ||
        (r.change.action==='恢复归档' && repeated.archive!==r.change.revision) ||
        (['分层拒绝','归档'].includes(r.change.action) && r.reason.trim().slice(0,800)!==repeated.reason) ||
        ('plan' in r.change && JSON.stringify(repeated.batch)!==JSON.stringify({plan:r.change.plan,pick:r.change.pick})) ||
        ('text' in r.change && r.change.text.trim() !== (r.change.action === '讨论' ? repeated.reason : repeated.after[0]?.label))) throw new Conflict(prev)
    return prev
  }
  if (r.base !== prev.revision) throw new Conflict(prev)
  const board = structuredClone(prev)
  const c = r.change
  const n = item(board,r.target) ?? (c.action==='恢复归档' || c.action==='撤销'
    ? archives(board).find(e=>e.focus===r.target)?.branch.nodes[0] : undefined)
  if (!n) throw Error('节点不存在或已归档')
  const e: Entry = { token: r.token, focus: n.id, base: prev.revision, revision: ++board.revision, time: Date.now(),
    action: c.action, actor: '我', reason: r.reason.trim().slice(0, 800), before: [structuredClone(n)], after: [n] }
  if (c.action === '撤销') {
    const old = undoable(prev)
    if (!old || old.focus !== n.id) throw Error('找不到可撤销的记录')
    e.undo = old.revision
    e.before = old.after
    e.after = old.before
    if (old.action==='归档') restore(board,n.id,old.revision)
    else if (old.action==='恢复归档') park(board,n)
    else {
      board.items = board.items.filter(x => !old.after.some(y => y.id === x.id && !old.before.some(z => z.id === x.id)))
      for (const original of old.before) board.items[board.items.findIndex(x => x.id === original.id)] = structuredClone(original)
    }
  } else if (c.action==='归档' || c.action==='恢复归档') {
    e.before = []
    e.after = []
    if (c.action==='归档') e.branch = park(board,n)
    else {
      restore(board,n.id,c.revision)
      e.archive = c.revision
    }
  } else if (c.action === '存档报告') {
    const result = c.report
    if (result.board !== prev.id || result.node !== n.id || result.base !== prev.revision) throw Error('报告与当前节点或版本不符')
    e.report = structuredClone(result)
    e.reason = result.summary.slice(0,800)
  } else if (c.action === '讨论') {
    n.notes = [...n.notes ?? [], clean(c.text, 800)]
    e.reason = n.notes.at(-1)!
  } else if (n.locked) throw Error('这个节点只读，可以留下讨论。')
  else if (c.action==='关联脑图') n.links = structuredClone(c.links)
  else if (c.action==='绑定文件') n.files=c.files.map(x=>checkedBinding({...x,node:n.id}))
  else if ('plan' in c) {
    const {plan,pick} = c
    e.batch = {plan,pick}
    if (c.action==='分层拒绝') Object.assign(e,rejectPlan(board,n,e.batch))
    else {
      Object.assign(e,mergePlan(board,n,e.batch))
      e.reason ||= plan.why
    }
  } else if (c.action === '新增') {
    const hidden = reserved(board)
    if (!c.id || hidden.has(c.id) || item(board, c.id) || board.items.length + hidden.size >= 600) throw Error('节点已存在或已到 600 项上限')
    const child = { id: c.id, parent: n.id, label: clean(c.text) }
    board.items.push(child)
    e.before = []
    e.after = [child]
  } else if (c.action === '验收') {
    if (board.id!=='v2' || !Object.keys(c.sources).length) throw Error('缺少 V2 工程依据')
    n.verification = {result:c.result, label:n.label, note:clean(c.note,700), sources:structuredClone(c.sources)}
    e.reason = c.result+' · '+n.verification.note
  } else if (c.action === '提案') {
    if (pending(n) && n.proposal) throw Error('请先处理当前提案')
    if (c.proposal.base !== prev.revision) throw new Conflict(prev)
    n.proposal = c.proposal
    n.state = undefined
    e.actor = 'Agent 提案'
  } else if (c.action === '依据') {
    if (n.evidence && (n.evidence.path !== c.evidence?.path || n.evidence.digest !== c.evidence?.digest || n.evidence.excerpt !== c.evidence?.excerpt)) {
      if (!pending(n)) n.proposal = undefined
      n.state = '待复核'
    }
    n.evidence = c.evidence
  } else if (c.action === '修改' || c.action === '采纳' || c.action === '委托改字') {
    if (c.action === '委托改字') {
      if (board.id==='v2' || !session || session !== grant?.session || grant.board !== board.id || !grant.nodes.includes(n.id) || pending(n)) throw Error('委托已失效或超出范围，请走提案流程')
      e.actor = 'Agent · 本窗委托'
    }
    if (c.action === '采纳' && (!n.proposal || !pending(n))) throw Error('没有待核对的内容')
    n.label = clean(c.text, 300)
    n.state = c.action === '采纳' ? '采纳' : '修改'
  } else {
    if (!pending(n) || !n.proposal) throw Error('没有待处理的提案')
    n.state = c.action
  }
  if (c.action==='分层拒绝' || c.action==='驳回') e.branch = branchOf(prev,item(prev,n.id)!)
  if (board.question === prev.items[0]!.label) board.question = board.items[0]!.label
  board.log.push(structuredClone(e))
  return upgradeProject(board)
}

let connection: Promise<IDBDatabase> | undefined
function database() {
  return connection ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('mindmap-v2-workspace', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('boards', { keyPath: 'id' })
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, result: (x:T) => void, fail: (e: unknown) => void) => void) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('boards', mode)
    let value: T
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error ?? Error('存储事务中断'))
    work(tx.objectStore('boards'), x => value = x, e => { reject(e); tx.abort() })
  })
}
// Only an explicit example link seeds the sample collection. Never replace
// a stored board, including one edited in an older version or another tab.
export async function openBrowserBoard(id:string) {
  if (remote) throw Error('请在浏览器本地模式打开')
  const seeds = localSeeds(id)
  if (seeds.length) await transaction<void>('readwrite',(store,done)=>{
    for (const board of seeds) {
      const key = store.getKey(board.id)
      key.onsuccess = () => { if (key.result===undefined) store.add(board) }
    }
    done(undefined)
  })
  const all = await list()
  const current = all.find(b=>b.id===id)
  if (!current) throw Error('本机没有此脑图')
  return {current,all}
}
export function list() {
  if (remote) return request<Board[]>('list')
  return transaction<Board[]>('readonly', (s, done) => {
    const q = s.getAll()
    q.onsuccess = () => done(q.result.map(contentView))
  })
}
export function read(id: string) {
  if (remote) return request<Board>('read',id)
  return transaction<Board>('readonly', (s, done, fail) => {
    const q = s.get(id)
    q.onsuccess = () => q.result ? done(contentView(q.result)) : fail(Error('本机没有此脑图'))
  })
}
export function addGroup(boards:Board[]) {
  if (remote) throw Error('请在工程主机打开另一工程')
  return transaction<void>('readwrite',(s,done)=>{
    for (const b of boards) s.add(b)
    done(undefined)
  })
}
export async function add(board: Board) {
  if (remote) throw Error('请从工程节点新建子图')
  await transaction<void>('readwrite', (s, done) => { s.add(board); done(undefined) })
  return read(board.id)
}
export async function commit(req: Request, session: string, grant: () => Grant | undefined) {
  if (remote) {
    try { return await request<Board>('commit',req) }
    catch (e) {
      if (e instanceof RemoteError && e.latest) throw new Conflict(e.latest)
      throw e
    }
  }
  await transaction<void>('readwrite', (s, done, fail) => {
    const q = s.get(req.board)
    q.onsuccess = () => {
      try {
        const next = apply(q.result, req, session, grant())
        if (['关联脑图','恢复归档','撤销'].includes(req.change.action)) {
          const all = s.getAll()
          all.onsuccess = ()=>{
            try {
              const boards = group(all.result.map(b=>contentView(b.id===next.id?next:b)),next)
              if (req.change.action==='关联脑图' && req.change.child && next!==q.result) {
                const child = req.change.child
                if (!group([child],next).length) throw Error('不能跨工程挂接')
                boards.push(child)
                s.add(child)
              }
              const links = edges(boards)
              if (req.change.action==='关联脑图') {
                for (const l of req.change.links) if (!links.some(x=>x.from===(next.space?.key??next.id) && x.node===req.target && x.map===l.map && x.target===l.target))
                  throw Error('目标已不存在，请重新选择')
              }
              validateLinks(boards,links,homeOf(next))
              s.put(next)
            } catch (e) { fail(e) }
          }
        } else if (next !== q.result) s.put(next)
        done(undefined)
      } catch (e) { fail(e) }
    }
  })
  const saved = await read(req.board)
  if (!saved.log.some(e => e.token === req.token)) throw Error('回读未找到记录，请重试')
  return saved
}
