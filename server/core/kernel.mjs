import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { contentView } from '../../src/core/board/desk-data.ts'
import { apply } from '../../src/core/board/desk-store.ts'
import { joinFiles, pack, unpack, workspaceBoards, keyOf } from '../../src/core/board/workspace.ts'

const limit = 16*1024*1024
const digest = data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const stateFile = path=>join(path,'.live.json')
function readJSON(file,remaining) {
  const stat = lstatSync(file)
  if (!stat.isFile() || (remaining.bytes-=stat.size)<0) throw Error('工程文件必须为普通文件且总量不超过 16 MB')
  return JSON.parse(readFileSync(file,'utf8'))
}
export async function loadSeed(path) {
  const left = {bytes:limit}
  if (!lstatSync(path).isDirectory()) return readJSON(path,left)
  if (!lstatSync(join(path,'maps')).isDirectory()) throw Error('需要 maps 子目录')
  return joinFiles(file=>readJSON(join(path,file),left))
}
function state(path,base) {
  let data
  try { data=readJSON(stateFile(path),{bytes:limit}) }
  catch (e) { if (e.code==='ENOENT') return; throw e }
  if (data.format!=='mindmap-live/1' || data.base!==base)
    throw Error('工程底稿已变，请保留 .live.json 并恢复配套底稿后导出，再迁移到新目录')
  if (!Array.isArray(data.boards) || !data.boards.length) throw Error('工程状态缺少脑图，请核对备份')
  return data.boards
}
export async function loadWorkspace(path) {
  const data = await loadSeed(path)
  const boards = lstatSync(path).isDirectory() && state(path,digest(data))
  return boards ? pack(boards,boards[0]) : data
}
export async function openProject(path) {
  if (!lstatSync(path).isDirectory()) throw Error('服务需要展开的工程目录')
  const seed = await loadSeed(path)
  const base = digest(seed)
  let boards = state(path,base)
  if (!boards) {
    const defaults = workspaceBoards()
    // Only an exact match can restore built-in proposals and source metadata.
    boards = isDeepStrictEqual(seed,JSON.parse(JSON.stringify(pack(defaults,defaults[0])))) ? defaults : unpack(seed)
    for (const b of boards) if (b.space) {
      b.id='map-'+b.space.key
      b.space.group=base
    }
  }
  boards=boards.map(contentView)
  const data=pack(boards,boards[0])
  unpack(data)
  return {base,boards,root:boards.find(b=>keyOf(b)===data.root).id}
}
const actions = new Set(['分层确认','分层拒绝','验收','存档报告','采纳','修改','讨论','暂缓','驳回','撤销','归档','恢复归档','新增','关联脑图','绑定文件','提案','依据'])
export async function commitProject(path,request) {
  const action=request?.change?.action
  if (!actions.has(action) || typeof request.token!=='string' || !request.token || request.token.length>160 ||
    ('plan' in request.change)!==action.startsWith('分层')) throw Error('无效的工程修改')
  const lock = join(path,'.live.lock')
  const tmp = join(path,'.live-'+randomUUID())
  let fd
  try { fd=openSync(lock,'wx',0o600) }
  catch (e) { if (e.code==='EEXIST') throw Error('工程正在写入，请稍后重试'); throw e }
  try {
    const {base,boards}=await openProject(path)
    const i=boards.findIndex(b=>b.id===request.board)
    if (i<0) throw Error('工程内没有此图')
    const next=apply(boards[i],request)
    if (next===boards[i]) return next
    boards[i]=next
    if (action==='关联脑图' && request.change.child) {
      const child=request.change.child
      if (typeof child.id!=='string' || !child.id || child.id.length>160 || boards.some(b=>b.id===child.id) ||
          child.space?.group!==next.space?.group || child.revision!==0 || child.log.length || child.items.length!==1)
        throw Error('请挂接本工程内的新图')
      boards.push({id:child.id,space:next.space && {...next.space,key:child.id},revision:0,log:[],question:child.question,items:child.items})
    }
    const data=pack(boards,next)
    unpack(data)
    if (action==='关联脑图') for (const l of request.change.links)
      if (!data.links.some(x=>x.from===keyOf(next) && x.node===request.target && x.map===l.map && x.target===l.target))
        throw Error('目标已不存在，请重新选择')
    const body=JSON.stringify({format:'mindmap-live/1',base,boards})
    if (Buffer.byteLength(body)>limit || Buffer.byteLength(JSON.stringify(data))>limit) throw Error('工程状态超过 16 MB')
    const file=openSync(tmp,'wx',0o600)
    try { writeFileSync(file,body); fsyncSync(file) } finally { closeSync(file) }
    if (digest(await loadSeed(path))!==base) throw Error('工程底稿在写入期间发生变化')
    renameSync(tmp,stateFile(path))
    return next
  } finally {
    closeSync(fd)
    unlinkSync(lock)
    try { unlinkSync(tmp) } catch (e) { if (e.code!=='ENOENT') throw e }
  }
}
