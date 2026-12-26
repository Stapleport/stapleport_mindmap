import { randomBytes } from 'node:crypto'
import { query, sections, verifyTask } from './src/core/audit/audit.ts'
import { coverage, parseResult, reportText, validate } from './src/core/audit/audit-report.ts'

export function execute(task, command, args, raw) {
  if (!['check','report','submit'].includes(command)) return query(task, command, args)
  const report = validate(task, parseResult(raw))
  return command === 'report' ? reportText(report) : { valid: true, coverage: coverage(report) }
}

export function bridge(now = Date.now) {
  const tasks = new Map()
  const purge = () => {
    for (const [key, job] of tasks) if (job.until <= now()) tasks.delete(key)
  }
  const token = () => randomBytes(24).toString('hex')
  async function run({ command, key, owner, task, args = [], raw }) {
    purge()
    if (command === 'start') {
      const snapshot = await verifyTask(task)
      sections(snapshot)
      if (tasks.size >= 12) throw Error('同时最多 12 个任务，请先结束旧连接')
      const key = token(), owner = token(), until = now() + 3600000
      tasks.set(key,{ owner, until, snapshot })
      return { key, owner, until }
    }
    const job = tasks.get(key)
    if (!job) throw Error('本机连接已失效，请在工作台重新连接')
    if (command === 'pull' || command === 'stop') {
      if (job.owner !== owner) throw Error('仅限发起窗口')
      if (command === 'stop') tasks.delete(key)
      return { active: command !== 'stop', raw: job.raw }
    }
    if (!Array.isArray(args) || args.length > 2 || args.some(s => typeof s !== 'string')) throw Error('参数错误')
    const result = execute(job.snapshot,command,args,raw)
    if (command !== 'submit') return result
    if (job.raw && job.raw !== raw) throw Error('已有结果待人复核，不能覆盖。请重新连接')
    job.raw = raw
    return { ...result, submitted: true, message: '已送回工作台，等待人确认。未写入脑图。' }
  }
  return { run, purge }
}

function attach(server) {
  const channel = bridge()
  const timer = setInterval(channel.purge, 60000)
  timer.unref()
  server.httpServer?.once('close', () => clearInterval(timer))
  server.middlewares.use('/__mindmap_agent', async (req,res) => {
    const send = (code, result) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(result))
    }
    const h = req.headers
    if (req.socket.remoteAddress !== '127.0.0.1' || h.host !== '127.0.0.1:' + req.socket.localPort ||
        (h.origin && h.origin !== 'http://' + h.host) || req.method !== 'POST' ||
        h['content-type'] !== 'application/json' || h['x-mindmap'] !== '1') return send(403,{ error: '仅限本机任务' })
    try {
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 6500000) return send(413,{ error: '任务太大，请缩小范围' })
        chunks.push(chunk)
      }
      send(200,await channel.run(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
    } catch (error) { send(400,{ error: error.message }) }
  })
}
export const agentPlugin = { name: 'mindmap-agent', configureServer: attach, configurePreviewServer: attach }
