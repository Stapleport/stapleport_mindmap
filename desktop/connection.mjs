import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { get } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { portNumber, forwardArgs } from '../server/tunnel.mjs'

export class ConnectionError extends Error {}

export function target({mode, host, port} = {}) {
  if (!['local','ssh'].includes(mode) || !['string','number'].includes(typeof port))
    throw new ConnectionError('请选择连接方式并填写端口。')
  try { port = portNumber(port) }
  catch { throw new ConnectionError('端口应在 1 到 65535 之间。') }
  if (mode === 'local') return {mode, port}
  try {
    if (typeof host !== 'string' || host.length > 255) throw Error()
    forwardArgs(host, 8745, port)
  } catch { throw new ConnectionError('请填写 SSH 配置中的主机别名，例如 work。') }
  return {mode, host, port}
}

export function sshArgs(host, local, remote) {
  return ['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ControlPath=none',
    '-o','IgnoreUnknown=ForkAfterAuthentication','-o','ForkAfterAuthentication=no','-o','ForwardX11=no','-o','ConnectTimeout=10',
    '-o','PermitLocalCommand=no', ...forwardArgs(host, local, remote)]
}

export function localPort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const {port} = server.address()
      server.close(() => resolve(port))
    })
  })
}

function checkWorkbench(url, port, signal) {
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
        if (res.statusCode === 200 && Number(remote) <= 65535 && (!port || Number(remote) === port)) resolve()
        else reject(new ConnectionError('该端口没有提供 Stapleport Mindmap 工作台，请核对服务和端口。'))
      })
    })
    req.once('error', reject)
  })
}

export async function connect(input, signal, onLost, run = spawn) {
  const {mode, host, port} = target(input)
  const ssh = mode === 'ssh'
  const local = ssh ? await localPort() : port
  signal.throwIfAborted()
  const url = 'http://127.0.0.1:' + local + '/desk.html'
  let child
  if (ssh) {
    const executable = process.platform === 'win32'
      ? join(process.env.SystemRoot, 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh'
    child = run(executable, sshArgs(host, local, port), {shell:false, windowsHide:true, stdio:'ignore'})
    const lost = message => { if (!signal.aborted) onLost(message) }
    child.once('error', () => lost('无法启动系统 SSH，请检查是否已安装 OpenSSH 客户端。'))
    child.once('exit', () => lost('SSH 已断开。请在终端核对主机指纹、密钥和主机别名后重试。'))
    signal.addEventListener('abort', () => {
      if (child.exitCode === null && child.signalCode === null) child.kill()
    }, {once:true})
  }
  const until = Date.now() + 16000
  while (true) {
    signal.throwIfAborted()
    try {
      await checkWorkbench(url, ssh ? port : undefined, AbortSignal.any([signal, AbortSignal.timeout(3000)]))
      signal.throwIfAborted()
      return {url, label:(host || '本机') + ' · ' + port}
    } catch (e) {
      if (e instanceof ConnectionError) throw e
      if (!ssh || Date.now() >= until) throw new ConnectionError('无法连接工作台。请确认工程主机已启动服务，端口正确。')
      await delay(250, undefined, {signal})
    }
  }
}

export function permitted(url, origin, method, resourceType) {
  try {
    const u = new URL(url)
    if (u.origin !== origin || u.username || u.password) return false
    if (u.protocol === 'blob:') return resourceType !== 'mainFrame' && resourceType !== 'subFrame'
    if (u.protocol !== 'http:') return false
    if (method === 'POST') return resourceType === 'xhr' && u.pathname === '/api/workspace'
    if (method !== 'GET') return false
    if (resourceType === 'mainFrame') return ['/', '/desk.html'].includes(u.pathname)
    return /^\/assets\/[\w.-]+$/.test(u.pathname)
  } catch { return false }
}
