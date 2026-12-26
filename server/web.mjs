import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { hostname, homedir } from 'node:os'
import { readFileSync, lstatSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Conflict } from '../src/core/board/desk-store.ts'
import { query } from '../workspace.mjs'
import { commitProject, openProject, loadWorkspace } from './core/kernel.mjs'
import { portNumber } from './tunnel.mjs'

const distribution=fileURLToPath(new URL('../dist-host/',import.meta.url))
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.md':'text/plain','.woff2':'font/woff2','.png':'image/png'}
function valid(req,token) {
  const a=Buffer.from(req.headers.authorization??'')
  const b=Buffer.from('Bearer '+token)
  return a.length===b.length && timingSafeEqual(a,b)
}
export function createWorkbench(path,token,dist=distribution) {
  if (!token || token.length<32) throw Error('缺少工程连接码')
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    const send=(status,body)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(body))
    const host=req.headers.host
    if (!/^127\.0\.0\.1:\d{1,5}$/.test(host) || (req.headers.origin && req.headers.origin!=='http://'+host)) return send(403,{})
    try {
      const url=req.url.split('?')[0]
      if (req.method==='GET') {
        if (url==='/' || url==='/desk.html') {
          const html=readFileSync(join(dist,'desk.html'),'utf8')
          return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html.replace('<head>','<head><meta name="mindmap-service" content="'+req.socket.localPort+'">'))
        }
        const installer=/^\/assets\/[0-9a-f]{16}-install\.py$/.test(url)
        if (installer || (/^\/assets\/[\w.-]+$/.test(url) && Object.hasOwn(types,extname(url)))) {
          const file=join(dist,url)
          if (lstatSync(file).isFile()) return res.writeHead(200,{'Content-Type':installer?'application/octet-stream':types[extname(url)]}).end(readFileSync(file))
        }
      }
      if (req.method!=='POST' || url!=='/api/workspace') return send(404,{})
      if (!valid(req,token)) return send(401,{error:'连接码无效或工程服务已重启'})
      let body=''
      for await (const chunk of req.setEncoding('utf8')) {
        body+=chunk
        if (body.length>1024*1024) return send(413,{error:'请求过大'})
      }
      const {op,args}=JSON.parse(body)
      if (op==='map.locate' || op==='map.resolve') return send(200,await query(await loadWorkspace(path),op,args))
      if (op==='commit') return send(200,await commitProject(path,args))
      const {boards,root}=await openProject(path)
      if (op==='list') return send(200,boards)
      if (op==='head') return send(200,{host:hostname(),root,versions:boards.map(b=>[b.id,b.revision])})
      if (op==='read') {
        const board=boards.find(b=>b.id===args)
        if (board) return send(200,board)
        return send(404,{error:'工程内没有此图'})
      }
      return send(400,{error:'不支持此操作'})
    } catch(e) {
      if (e instanceof Conflict) return send(409,{latest:e.latest,error:e.message})
      if (e.code==='ENOENT') return send(404,{error:'工程文件或构建产物缺失'})
      return send(400,{error:e.code?'读取或保存工程失败':e.message})
    }
  })
}
async function main([mode,...args]) {
  if (mode!=='code' && mode!=='--local') throw Error('本机服务须显式启用 --local')
  const [path='.mindmap',value=8745]=mode==='code'?[mode,...args]:args
  const port=portNumber(value)
  const dir=join(homedir(),'.local','state','mindmap-workbench')
  const file=join(dir,String(port))
  if (mode==='code') {
    if (!process.stdout.isTTY) throw Error('请在个人交互终端查看连接码')
    return console.log(readFileSync(file,'utf8'))
  }
  const project=resolve(path)
  const {boards}=await openProject(project)
  readFileSync(join(distribution,'desk.html'))
  // Opt in for a single in-place restart of the same host, project and port.
  const reuse=process.env.MINDMAP_REUSE_CODE===project+'#'+port
  let token
  if (reuse) {
    const info=lstatSync(file)
    if (!info.isFile() || (info.mode & 0o777)!==0o600 || info.uid!==process.getuid?.())
      throw Error('连接码文件权限异常')
    token=readFileSync(file,'utf8')
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error('连接码格式异常')
  } else token=randomBytes(32).toString('base64url')
  const server=createWorkbench(project,token)
  server.on('error',e=>{console.error(e.message);process.exitCode=1})
  server.listen(port,'127.0.0.1',()=>{
    mkdirSync(dir,{recursive:true,mode:0o700})
    if (!reuse) {
      const tmp=file+'.'+process.pid
      writeFileSync(tmp,token,{flag:'wx',mode:0o600})
      renameSync(tmp,file)
    }
    console.log(hostname(),project,boards.length+' 张图','http://127.0.0.1:'+port+'/','连接码请在另一终端执行 node server/web.mjs code '+port)
  })
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
