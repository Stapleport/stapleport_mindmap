import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function portNumber(port) {
  if (!/^[1-9]\d{0,4}$/.test(String(port)) || Number(port)>65535) throw Error('端口应在 1 至 65535 之间')
  return Number(port)
}
export function forwardArgs(host,local=8745,remote=8745) {
  if (!/^(?:[\w.][\w.-]*@)?[a-zA-Z0-9][\w.-]*$/.test(host??'')) throw Error('请提供 SSH 配置中的主机别名')
  return ['-NT','-o','ExitOnForwardFailure=yes','-o','ForwardAgent=no','-o','ServerAliveInterval=30',
    '-L','127.0.0.1:'+portNumber(local)+':127.0.0.1:'+portNumber(remote),host]
}
export function tunnel(host,local=8745,remote=8745) {
  const args=forwardArgs(host,local,remote)
  console.log('SSH 连接成功后打开 http://127.0.0.1:'+local+'/ ，在工程主机运行 node server/web.mjs code '+remote+' 获取连接码。Ctrl+C 断开。')
  return spawn('ssh',args,{stdio:'inherit',shell:false})
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  tunnel(...process.argv.slice(2)).on('error',e=>{console.error(e.message);process.exitCode=1})
    .on('exit',code=>{process.exitCode=code??1})
}
