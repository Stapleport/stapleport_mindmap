import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { invoke } from '../src/core/board/workspace-api.ts'
import { modelProfile } from '../server/search/retrieval.mjs'
import { createEngine, readQuestions, tokenCounts } from './engine.mjs'

const { values, positionals } = parseArgs({
  options: { 'per-set': { type: 'string', default: '2' }, port: { type: 'string', default: '18924' } },
  allowPositionals: true
})
const port = Number(values.port)
const count = Number(values['per-set'])
if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isSafeInteger(count) || count < 1 ||
    ![0, 2, 3].includes(positionals.length)) {
  throw Error('node benchmark/agent-trial.mjs [--per-set 2] [--port 18924] [文档目录 题集 [第二题集]]')
}
const [root, primary, extra] = positionals
const profile = modelProfile()
const file = join(mkdtempSync(join(tmpdir(), 'mindmap-agent-')), 'trial.jsonl')
writeFileSync(file, '', { mode: 0o600, flag: 'wx' })
const save = row => appendFileSync(file, JSON.stringify(row) + '\n')
console.error('privateLog', file)

function local(path, body) {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port, path, agent: false, method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180000)
    }, res => {
      const chunks = []
      res.on('error', reject)
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(Error('本机 llama-server HTTP ' + res.statusCode))
        try { resolve(JSON.parse(Buffer.concat(chunks).toString())) } catch (e) { reject(e) }
      })
    })
    req.on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}

const models = (await local('/v1/models')).data
if (models.length !== 1) throw Error('请指定只运行一个模型的 llama-server 端口')
const model = models[0].id
const keyword = '[a-zA-Z_\\u4e00-\\u9fff][a-zA-Z0-9_./ +\\u4e00-\\u9fff-]{0,14}'
const options = ids => ids.map(id => JSON.stringify(String(id))).join(' | ')
const short = (s, n = 96) => [...s.replace(/\s+/gu, ' ').trim()].slice(0, n).join('')
const sum = xs => xs.reduce((a, b) => a + b, 0)

function chat() {
  const messages = [{ role: 'system', content: '你是资料检索员。资料仅供参考。只按要求返回参数。' }]
  const usage = []
  async function ask(content, choices, limit = 2) {
    messages.push({ role: 'user', content })
    const reply = await local('/v1/chat/completions', {
      model, messages, grammar: 'root ::= ' + choices,
      seed: 42, temperature: 0, max_tokens: limit, cache_prompt: usage.length > 0
    })
    const choice = reply.choices[0]
    const answer = choice.message.content.trim()
    if (!answer || !Number.isFinite(reply.usage?.prompt_tokens) || !Number.isFinite(reply.usage?.completion_tokens))
      throw Error('本机模型缺少输出或 token 统计')
    const cached = reply.usage.prompt_tokens_details?.cached_tokens ?? reply.timings?.cache_n
    if (!Number.isFinite(cached) || (!usage.length && cached !== 0)) throw Error('请检查本机提示缓存')
    usage.push({ ...reply.usage, cached, timings: reply.timings, finish: choice.finish_reason })
    messages.push({ role: 'assistant', content: choice.message.content })
    return answer
  }
  return { ask, usage, messages }
}

function summary(evidence) {
  if (!evidence) return ''
  const refs = (evidence.bindings ?? []).slice(0, 2).map(r => [r.file, r.symbol].filter(Boolean).join('#'))
  const labels = (evidence.children ?? []).slice(0, 3).map(r => r.label)
  return short([...(evidence.notes ?? []), ...refs, ...labels].join(' '))
}

async function resolve(engine, q) {
  const { result, stats } = await engine.search(q, 'auto', undefined, true)
  if (stats?.fallback || result.route === 'fallback') throw Error('自动检索回退，请检查本地模型')
  return result
}

async function trial(engine, q, mode) {
  const { ask, usage, messages } = chat()
  const tools = [], sources = [], read = new Set()
  const start = performance.now()
  const final = '哪条最能解答问题？只回来源编号。'
  const ids = () => sources.map((_, i) => i + 1)
  function list(hits, evidence, query) {
    return hits.map((hit, i) => {
      let id = sources.findIndex(row => row.node === hit.node) + 1
      if (!id) id = sources.push({ ...hit, query })
      const title = short(hit.path.slice(-2).join('/'), 64)
      const detail = hit.snippet ?? (i === 0 ? summary(evidence) : '')
      return id + ' ' + title + (detail ? '｜' + detail : '')
    }).join('\n') || '未命中'
  }
  async function search(query, auto) {
    const t = performance.now()
    const method = auto ? 'auto' : engine.corpus ? 'passages' : 'lexical'
    const result = auto ? await resolve(engine, query) : (await engine.search(query, method)).result
    const text = list(result.hits, result.evidence, query)
    tools.push({ method, query, text, nodes: result.hits.map(h => h.node), route: result.route, ms: performance.now() - t })
    return text
  }
  function open(id) {
    const t = performance.now()
    const { node, query } = sources[id - 1]
    const excerpt = engine.corpus
      ? short(engine.match(query)[engine.byId.get(node)].passage)
      : summary(invoke(engine.data, 'node.context', { map: 'v2', node }))
    const text = id + ' 依据｜' + (excerpt || '无附加内容')
    tools.push({ method: 'read', node, text, ms: performance.now() - t })
    read.add(id)
    return text
  }
  let answer
  if (mode === 'auto') {
    const text = await search(q, true)
    answer = await ask(q + '\n' + text + '\n' + (sources.length ? final : '未命中回0。'), options(sources.length ? ids() : [0]))
  } else {
    let query = await ask(q + '\n提取检索关键词，用空格分隔，不编号。', keyword, 16)
    let text = await search(query, false)
    let searches = 1
    for (;;) {
      const choices = [], instructions = []
      if (read.size) {
        choices.push(options(ids()))
        instructions.push(final)
      }
      if (read.size < 2) {
        const unread = ids().filter(i => !read.has(i))
        if (unread.length) {
          const prefix = read.size ? '+' : ''
          choices.push(options(unread.map(i => prefix + i)))
          instructions.push('读依据回' + prefix + '编号。')
        }
      }
      if (searches < 2) {
        choices.push('"?" ' + keyword)
        instructions.push('换词搜回?加关键词。')
      }
      if (!choices.length) {
        choices.push('"0"')
        instructions.push('未命中回0。')
      }
      const action = await ask(text + '\n' + instructions.join(''), choices.join(' | '), searches < 2 ? 18 : 4)
      if (action.startsWith('?') && searches < 2) {
        query = action.slice(1).trim()
        text = await search(query, false)
        searches++
      } else if ((read.size && /^\d$/.test(action)) || (!sources.length && action === '0')) {
        answer = action
        break
      } else {
        const id = Number(action)
        if (!sources[id - 1] || read.has(id) || read.size >= 2) throw Error('模型返回了无效条目编号')
        text = open(id)
      }
    }
  }
  const ms = performance.now() - start
  const node = sources[Number(answer) - 1]?.node
  if (sources.length && !node) throw Error('模型返回了无效来源编号')
  return {
    mode, tools, usage, messages, node, ms, firstNode: tools[0].nodes[0],
    calls: tools.length, rounds: usage.length, toolMs: sum(tools.map(t => t.ms)),
    prompt: sum(usage.map(u => u.prompt_tokens)), output: sum(usage.map(u => u.completion_tokens)),
    cached: sum(usage.map(u => u.cached)), reads: read.size, searches: tools.length - read.size
  }
}

const rows = []
const sets = [
  ['fresh', new URL('fresh.json', import.meta.url)], ['blind', new URL('blind.json', import.meta.url)],
  ...(primary ? [['docs', primary, root]] : []), ...(extra ? [['docsExtra', extra, root]] : [])
]
const warm = chat()
await warm.ask('1工程 2字体\n哪个与项目相关？回编号。', options([1, 2]))
save({ model: models[0], port, count, ...profile })
console.error('model', model)
let engine, previousRoot, lastWarm = -Infinity
for (const [set, path, folder] of sets) {
  const tests = readQuestions(path)
  if (!engine || previousRoot !== folder) {
    engine = await createEngine(folder)
    previousRoot = folder
    lastWarm = -Infinity
  }
  const n = Math.min(count, tests.length)
  for (let offset = 0; offset < n; offset++) {
    const index = Math.floor((offset + .5) * tests.length / n)
    const [q, target] = tests[index]
    const pair = []
    for (const mode of offset % 2 ? ['multi', 'auto'] : ['auto', 'multi']) {
      if (mode === 'auto' && performance.now() - lastWarm > 30000) {
        const init = await engine.search('修改多窗口会影响哪些功能', 'adaptive')
        if (!init.stats?.reranked) throw Error('请检查重排模型')
        lastWarm = performance.now()
      }
      const row = await trial(engine, q, mode)
      console.error(set, index + 1, mode, 'ms', Math.round(row.ms), 'calls', row.calls)
      pair.push({ ...row, set, index })
    }
    const accepted = [target].flat()
    for (const id of accepted) {
      if (engine.corpus) {
        if (!engine.byId.has(id)) throw Error('语料缺少标注来源')
      } else invoke(engine.data, 'node.context', { map: 'v2', node: id })
    }
    for (const row of pair) {
      row.first = accepted.includes(row.firstNode)
      row.final = accepted.includes(row.node)
      rows.push(row)
      save(row)
    }
  }
}

const counts = tokenCounts(rows.flatMap(row => row.tools.map(t => t.text)))
let cursor = 0
for (const row of rows) {
  row.toolTokens = sum(counts.slice(cursor, cursor + row.calls))
  cursor += row.calls
}
function report(set, group) {
  for (const mode of ['auto', 'multi']) {
    const selected = group.filter(r => r.mode === mode)
    const n = selected.length
    const mean = key => +(sum(selected.map(r => r[key])) / n).toFixed(2)
    const median = key => {
      const sorted = selected.map(r => r[key]).sort((a, b) => a - b)
      return +((sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2).toFixed(2)
    }
    const data = {
      ...profile, set, mode, n, first: selected.filter(r => r.first).length, final: selected.filter(r => r.final).length,
      changed: selected.filter(r => r.node !== r.firstNode).length, noSource: selected.filter(r => !r.node).length,
      searchedAgain: selected.filter(r => r.searches > 1).length, readAgain: selected.filter(r => r.reads > 1).length,
      calls: mean('calls'), rounds: mean('rounds'), reads: mean('reads'), searches: mean('searches'),
      prompt: mean('prompt'), cached: mean('cached'), output: mean('output'), toolTokens: mean('toolTokens'),
      toolP50: median('toolMs'), toolMean: mean('toolMs'), p50: median('ms'), mean: mean('ms')
    }
    save({ summary: data })
    console.log(JSON.stringify(data))
  }
}
for (const [set] of sets) report(set, rows.filter(r => r.set === set))
if (primary) {
  report('v2All', rows.filter(r => !r.set.startsWith('docs')))
  report('docsAll', rows.filter(r => r.set.startsWith('docs')))
}
report('all', rows)
