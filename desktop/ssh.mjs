import { spawn } from 'node:child_process'
import { join } from 'node:path'

const operations = new Set(['head','list','read','commit','map.locate','map.resolve'])
const requestLimit = 1024 * 1024
const responseLimit = 32 * requestLimit
const unavailable = '无法启动系统 SSH，请检查是否已安装 OpenSSH 客户端。'
const disconnected = 'SSH 已断开。请检查主机别名、指纹、密钥、远端安装目录及 Node.js 24 环境。'
const invalid = '远端响应无效，请核对两端版本，并确认 SSH 登录脚本未向标准输出写入内容。'

function absolute(path) {
  return typeof path === 'string' && path.startsWith('/') && path.isWellFormed() &&
    Buffer.byteLength(path) <= 4096 && !/[\x00-\x1f\x7f-\x9f]/.test(path) &&
    path.slice(1).split('/').every(part => part && part !== '.' && part !== '..')
}

export function validateSSH(input) {
  const {host, directory, install} = input ?? {}
  if (typeof host !== 'string' || !/^[A-Za-z0-9][\w.-]{0,254}$/.test(host))
    throw Error('请填写 SSH 配置中的主机别名，例如 work。')
  if (!absolute(directory) || directory.split('/').includes('.mindmap'))
    throw Error('请填写远端工程目录的绝对路径，不能选择 .mindmap 目录或文件系统根目录。')
  // OpenSSH joins the command arguments for the remote shell. Only this path enters it.
  if (!absolute(install) || !/^\/[\w./-]+$/.test(install))
    throw Error('请填写远端安装目录的绝对路径，只能使用英文字母、数字、斜杠、点、下划线和短横线。')
  return {host, directory, install}
}

function launch(run, host, install) {
  const options = [
    'BatchMode=yes','StrictHostKeyChecking=yes','ControlMaster=no','ControlPath=none',
    'IgnoreUnknown=ForkAfterAuthentication','ForkAfterAuthentication=no','PermitLocalCommand=no',
    'ForwardAgent=no','ForwardX11=no','ClearAllForwardings=yes','Tunnel=no',
    'ConnectTimeout=10','ServerAliveInterval=15','ServerAliveCountMax=2'
  ]
  try {
    const file = process.platform === 'win32'
      ? join(process.env.SystemRoot, 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh'
    return run(file, ['-T', ...options.flatMap(o => ['-o', o]), '--', host,
      'node', install+'/server/ssh.mjs', '--stdio'], {shell:false, windowsHide:true, stdio:['pipe','pipe','ignore']})
  } catch { throw Error(unavailable) }
}

export async function openSSH(input, signal, onLost, run = spawn) {
  const {host, directory, install} = validateSSH(input)
  const cancelled = 'SSH 连接已取消。'
  if (signal.aborted) throw Error(cancelled)
  const child = launch(run, host, install)
  const pending = new Map()
  let nextId = 0
  let ready = false
  let failure
  const abort = () => stop(cancelled)
  function stop(message) {
    if (failure) return
    failure = Error(message)
    signal.removeEventListener('abort', abort)
    for (const request of pending.values()) {
      clearTimeout(request.timer)
      request.reject(failure)
    }
    pending.clear()
    child.stdin?.destroy()
    child.stdout?.destroy()
    if (child.exitCode == null && child.signalCode == null) child.kill()
    if (ready && !signal.aborted) onLost(message)
  }

  function receive(line) {
    const frame = JSON.parse(line)
    const {id, status, data} = frame
    const request = pending.get(id)
    if (!request || !Number.isInteger(status) || status < 200 || status > 599 || data === undefined)
      return stop(invalid)
    clearTimeout(request.timer)
    pending.delete(id)
    request.resolve({status, data})
  }

  // Bound incomplete lines too, and keep split UTF-8 characters intact.
  const decoder = new TextDecoder('utf-8', {fatal:true})
  let line = ''
  let bytes = 0
  function read(chunk) {
    try {
      let start = 0
      while (!failure && start < chunk.length) {
        const lf = chunk.indexOf(10, start)
        const end = lf < 0 ? chunk.length : lf
        bytes += end - start
        if (bytes > responseLimit) return stop('远端响应过大，SSH 连接已关闭。')
        line += decoder.decode(chunk.subarray(start, end), {stream:lf < 0})
        if (lf < 0) break
        receive(line)
        line = ''
        bytes = 0
        start = lf + 1
      }
    } catch { stop(invalid) }
  }

  async function send(op, args) {
    if (failure) throw failure
    if (pending.size >= 8) throw Error('远端请求过多，请稍后重试。')
    const id = nextId
    let body
    try { body = JSON.stringify({id, op, args}) }
    catch { throw Error('远端请求格式无效。') }
    if (Buffer.byteLength(body) > requestLimit) throw Error('远端请求超过 1 MiB。')
    nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => stop('远端响应超时，请重新连接并核对工程状态。'), id === 0 ? 20000 : 45000)
      pending.set(id, {resolve, reject, timer})
      try { child.stdin.write(body+'\n') }
      catch { stop(disconnected) }
    })
  }

  const lost = () => stop(disconnected)
  child.on('error', () => stop(unavailable))
  child.once('exit', lost)
  child.once('close', lost)
  child.stdin.on('error', lost)
  child.stdout.on('error', lost)
  child.stdout.once('end', lost)
  child.stdout.on('data', read)
  signal.addEventListener('abort', abort, {once:true})
  if (signal.aborted) abort()
  const {status, data} = await send('open', {directory})
  if (status !== 200) stop('无法打开远端工程，请检查目录是否存在、读写权限和工程状态。')
  else if (data?.directory !== directory || typeof data.created !== 'boolean') stop(invalid)
  if (failure) throw failure
  ready = true
  return {
    label:host+' · '+directory, created:data.created,
    async call(op, args = null) {
      if (!operations.has(op)) throw Error('不支持此远端操作。')
      return send(op, args)
    }
  }
}
