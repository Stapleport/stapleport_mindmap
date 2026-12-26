import { readFile } from 'node:fs/promises'
import { get } from 'node:http'
import { extname, join } from 'node:path'
import { portNumber } from '../server/tunnel.mjs'
import { openSSH } from './ssh.mjs'

export class ConnectionError extends Error {}
export const projectOrigin = 'mindmap://project'

function checkWorkbench(url, signal) {
  return new Promise((resolve, reject) => {
    const req = get(url, {agent:false, signal}, res => {
      let html = ''
      res.setEncoding('utf8')
      res.on('data', chunk => {
        html += chunk
        if (html.length > 65536) res.destroy(Error('size'))
      })
      res.once('error', reject)
      res.once('end', () => {
        const remote = html.match(/<meta name="mindmap-service" content="([1-9]\d{0,4})">/)?.[1]
        if (res.statusCode === 200 && Number(remote) <= 65535) resolve()
        else reject(new ConnectionError('该端口没有提供 Stapleport Mindmap 工作台，请核对服务和端口。'))
      })
    })
    req.once('error', reject)
  })
}

export async function connect(input, signal, onLost, allowLocal=false) {
  signal.throwIfAborted()
  if (input?.mode==='ssh') {
    try {
      const session = await openSSH(input, signal, onLost)
      return {...session, url:projectOrigin+'/desk.html'}
    } catch (e) { throw new ConnectionError(e.message) }
  }
  if (input?.mode!=='local' || allowLocal!==true)
    throw new ConnectionError('本机连接未启用，请使用 --allow-local 启动。')
  let port
  try {
    if (!['number','string'].includes(typeof input.port)) throw Error()
    port = portNumber(input.port)
  } catch { throw new ConnectionError('端口应在 1 到 65535 之间。') }
  const url = 'http://127.0.0.1:'+port+'/desk.html'
  try {
    await checkWorkbench(url, AbortSignal.any([signal, AbortSignal.timeout(3000)]))
    signal.throwIfAborted()
    return {url,label:'本机 · '+port}
  } catch (e) {
    if (e instanceof ConnectionError) throw e
    throw new ConnectionError('无法连接工作台。请确认本机工程服务已启动，端口正确。')
  }
}

const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css',
  '.png':'image/png','.mjs':'text/plain','.md':'text/plain','.py':'application/octet-stream'}
const headers = {
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
}

// Registered on a single in-memory Electron session. No listener or forwarding port.
export async function projectRequest(request, call) {
  const u = new URL(request.url)
  const page = u.pathname==='/' || u.pathname==='/desk.html'
  const type = page?'mainFrame':request.method==='POST'?'xhr':'other'
  if (!permitted(request.url,projectOrigin,request.method,type)) return new Response(null,{status:403})
  if (request.method==='POST') {
    try {
      const {op,args} = await request.json()
      const {status,data} = await call(op,args)
      return Response.json(data,{status,headers})
    } catch { return Response.json({error:'SSH 工程请求失败，请检查连接和请求大小。'},{status:400,headers}) }
  }
  const path = page?'desk.html':u.pathname.slice(1)
  const mime = types[extname(path)]
  if (mime) {
    try {
      const data = await readFile(join(import.meta.dirname,'..','dist-host',path))
      return new Response(data,{headers:{...headers,'Content-Type':mime}})
    } catch {}
  }
  return new Response(null,{status:404})
}

export function permitted(url, origin, method, resourceType) {
  try {
    const u = new URL(url)
    if (u.protocol === 'blob:') return method==='GET' && url.startsWith('blob:'+origin+'/') &&
      resourceType!=='mainFrame' && resourceType!=='subFrame'
    if (u.username || u.password || u.protocol+'//'+u.host!==origin) return false
    if (origin!==projectOrigin && (u.protocol!=='http:' || u.hostname!=='127.0.0.1')) return false
    if (method === 'POST') return resourceType === 'xhr' && u.pathname === '/api/workspace'
    if (method !== 'GET') return false
    if (resourceType === 'mainFrame') return ['/', '/desk.html'].includes(u.pathname)
    return /^\/assets\/[\w.-]+$/.test(u.pathname)
  } catch { return false }
}
