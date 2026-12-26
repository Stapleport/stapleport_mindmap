import { once } from 'node:events'
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { Conflict } from '../src/core/board/desk-store.ts'
import { pack, splitFiles, unpack } from '../src/core/board/workspace.ts'
import { query } from '../workspace.mjs'
import { commitProject, loadWorkspace, openProject } from './core/kernel.mjs'

const maxBytes=1024*1024
const error=(id,status,error)=>({id,status,data:{error}})

// One process owns one session. Keep its cwd on the selected directory so
// replacing a parent or .mindmap cannot redirect relative kernel writes.
function checkDirectory(path) {
  const here=lstatSync('.',{bigint:true})
  const target=lstatSync(path,{bigint:true})
  if (!target.isDirectory() || target.dev!==here.dev || target.ino!==here.ino || realpathSync.native(path)!==path)
    throw Error('工程目录已变或含符号链接，请重新连接')
}

function initialize(name) {
  const key=crypto.randomUUID()
  const board={id:key,question:name,revision:0,log:[],items:[{id:'root',label:name}],
    space:{key,root:key,id:crypto.randomUUID(),group:crypto.randomUUID()}}
  const data=pack([board],board)
  unpack(data)
  // splitFiles places the manifest last, after the files it references.
  writeFileSync('.gitignore','*\n',{flag:'wx',mode:0o600})
  mkdirSync('maps',{mode:0o700})
  for (const [file,value] of splitFiles(data))
    writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
}

async function open(directory) {
  if (typeof directory!=='string' || !directory.startsWith('/') || directory==='/' || resolve(directory)!==directory ||
      directory.split('/').includes('.mindmap') || /[\x00-\x1f\x7f-\x9f]/.test(directory) ||
      !directory.isWellFormed() || Buffer.byteLength(directory)>4096)
    throw Error('请填写现有项目的规范绝对路径，不能选择根目录或 .mindmap')
  if (realpathSync.native(directory)!==directory) throw Error('项目路径不能含符号链接')
  process.chdir(directory)
  checkDirectory(directory)
  const path=join(directory,'.mindmap')
  let created=false
  if (!lstatSync('.mindmap',{throwIfNoEntry:false})) {
    try {
      mkdirSync('.mindmap',{mode:0o700})
      created=true
    } catch (e) {
      if (e.code!=='EEXIST') throw e
    }
  }
  if (!lstatSync('.mindmap').isDirectory()) throw Error('.mindmap 必须是目录，不能是符号链接')
  process.chdir('.mindmap')
  checkDirectory(path)
  if (created) initialize(basename(directory).trim() || '未命名脑图')
  await openProject('.')
  return {directory,created}
}

async function request(directory,id,op,args) {
  const ok=data=>({id,status:200,data})
  checkDirectory(join(directory,'.mindmap'))
  if (op==='commit') return ok(await commitProject('.',args))
  if (op==='map.locate' || op==='map.resolve') {
    if (op==='map.locate' && args?.mode!==undefined && !['lexical','auto'].includes(args.mode))
      return error(id,400,'SSH 工程仅支持自动或文字匹配')
    return ok(await query(await loadWorkspace('.'),op,args))
  }
  if (!['list','head','read'].includes(op)) return error(id,400,'不支持此操作')
  const {root,boards}=await openProject('.')
  if (op==='list') return ok(boards)
  if (op==='head') return ok({host:'SSH · '+basename(directory),root,versions:boards.map(b=>[b.id,b.revision])})
  const board=boards.find(b=>b.id===args)
  return board ? ok(board) : error(id,404,'工程内没有此图')
}

async function reply(directory,line) {
  let id=null
  try {
    const message=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(line))
    if (!Number.isSafeInteger(message?.id) || message.id<0) return error(null,400,'无效的请求编号')
    id=message.id
    const {op,args}=message
    if (!directory) {
      if (id!==0 || op!=='open') return error(id,400,'请先打开项目目录')
      return {id,status:200,data:await open(args?.directory)}
    }
    if (op==='open' || !id) return error(id,400,'切换项目请建立新连接')
    return await request(directory,id,op,args)
  } catch (e) {
    if (e instanceof Conflict) return {id,status:409,data:{latest:e.latest,error:e.message}}
    if (e.code==='ENOENT') return error(id,404,'项目目录或工程文件缺失')
    if (e instanceof SyntaxError) return error(id,400,'请求或工程文件的 JSON 格式无效')
    return error(id,400,e.code?'无法访问工程，请检查路径和权限':e.message)
  }
}

async function send(response) {
  if (!process.stdout.write(JSON.stringify(response)+'\n')) await once(process.stdout,'drain')
}

async function serve() {
  process.umask(0o077)
  // The optional model worker stores vectors in a host-wide cache.
  process.env.MINDMAP_DISABLE_VECTORS='1'
  process.stdout.on('error',()=>process.stdin.destroy())
  let directory
  const line=Buffer.allocUnsafe(maxBytes)
  let length=0
  for await (const chunk of process.stdin) {
    for (let start=0; start<chunk.length;) {
      const end=chunk.indexOf(10,start)
      const stop=end<0?chunk.length:end
      if (length+stop-start>maxBytes) return send(error(null,413,'请求过大'))
      length+=chunk.copy(line,length,start,stop)
      if (end<0) break
      const response=await reply(directory,line.subarray(0,length))
      await send(response)
      if (!directory) {
        if (response.status!==200) return
        directory=response.data.directory
      }
      length=0
      start=end+1
    }
  }
  // An unterminated line on disconnect must never be applied.
}

if (import.meta.main) {
  if (process.argv.length!==3 || process.argv[2]!=='--stdio' || process.stdin.isTTY || process.stdout.isTTY) {
    console.error('请通过无终端的 SSH 连接运行 node server/ssh.mjs --stdio')
    process.exitCode=1
  } else await serve().catch(()=>{process.exitCode=1})
}
