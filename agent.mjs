import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { createTask, guidance, sections, verifyTask } from './src/core/audit/audit.ts'
import { execute } from './agent-bridge.mjs'

const help = [
  '在 V2 目录用 Node 24 执行。TASK 是本机任务码或任务包路径。',
  'node agent.mjs index TASK [页码]',
  'node agent.mjs search TASK "词语 别名" [页码]',
  'node agent.mjs read TASK D1.1',
  'node agent.mjs template TASK',
  'node agent.mjs check|report|submit TASK result.json',
  'node agent.mjs pack read|audit "问题" 文档路径... > task.json',
  'submit 仅限本机任务码。pack 仅读指定文件，结果和任务包请放在项目外的私有目录。',
  guidance
].join('\n')
function read(file, max = 6500000) {
  if (!file) throw Error('缺少文件路径')
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > max) throw Error('请提供大小限制内的普通文件')
  return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file))
}
async function main([command, source, ...args]) {
  if (!command || ['help','--help','-h'].includes(command)) return help
  if (command === 'pack') {
    const [goal, ...files] = args
    if (files.length > 24) throw Error('最多选 24 份资料')
    const t = await createTask({ board:'local', node:'files', base:0, mode:source, goal, path:'本地文档' },
      files.map(file => ({ name:basename(file), text:read(file,4000000) })))
    sections(t)
    return t
  }
  if (!['index','search','read','template','check','report','submit'].includes(command) || !source) throw Error(help)
  const raw = ['check','report','submit'].includes(command) ? read(args[0],512000) : undefined
  if (!/^[\da-f]{48}$/.test(source)) {
    if (command === 'submit') throw Error('离线任务请将结果 JSON 导入工作台')
    return execute(await verifyTask(JSON.parse(read(source))),command,args,raw)
  }
  const response = await fetch('http://127.0.0.1:8742/__mindmap_agent', {
    method:'POST', headers:{ 'Content-Type':'application/json', 'X-Mindmap':'1' }, redirect:'error',
    body:JSON.stringify({ command, key:source, args:raw ? [] : args, raw }), signal:AbortSignal.timeout(8000)
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}
try {
  const result = await main(process.argv.slice(2))
  console.log(typeof result === 'string' ? result.replace(/\n$/,'') : JSON.stringify(result,null,2))
} catch (err) {
  console.error(err.message === 'fetch failed' ? '本机工作台未连接，请检查 8742 端口和任务有效期' : err.message)
  process.exitCode = 1
}
