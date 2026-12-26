import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { posix, resolve, join as localPath, basename as localName } from 'node:path'

const { basename, dirname, join } = posix
const markdown = /\.(?:md|markdown)$/i
const isIndex = id => /^(?:readme|index)\.(?:md|markdown)$/i.test(basename(id))
const stem = id => basename(id).replace(markdown, '')
const ignored = /^(?:node_modules|vendor|dist|out|build|target|cache|coverage|artifacts|__pycache__)$/i
const sensitive = /(?:^|[.\s_-])(?:private|sensitive|credentials?|secrets?|passwd|passwords?|tokens?|(?:api|private|access|ssh)[_-]?keys?|keys?|mnemonics?|id_rsa|id_ed25519|env|pem)(?:[.\s_-]|$)/i
const excluded = name => name.startsWith('.') || name.includes('\\') || sensitive.test(name) || /密钥|私钥|凭据|口令|密码|助记词|敏感|私密/.test(name)
const link = /\[([^\]\n]+)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g
const heading = /^ {0,3}(#{1,6})\s+(.+)/
const shorten = (s, n) => Array.from(s).slice(0, n).join('')
const plain = s => s.replace(link, '$1').replace(/[`*<>|]+/g, ' ').replace(/\s+/g, ' ').trim()

function documents(root) {
  const ids = []
  function visit(dir) {
    const folder = localPath(root, dir)
    if (!lstatSync(folder).isDirectory() || realpathSync(folder) !== folder) throw Error('文档目录发生变化')
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (excluded(entry.name)) continue
      const id = join(dir, entry.name)
      if (entry.isDirectory() && !ignored.test(entry.name)) visit(id)
      if (entry.isFile() && markdown.test(id) && lstatSync(localPath(root, id)).nlink === 1) ids.push(id)
    }
  }
  visit('')
  return ids.sort()
}

function read(root, id) {
  const file = localPath(root, id)
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(file) !== file) throw Error('文档路径发生变化')
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  let body
  try {
    const opened = fstatSync(fd)
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.nlink !== 1) throw Error('文档发生变化')
    body = readFileSync(fd, 'utf8').replace(/\r\n/g, '\n')
  } finally {
    closeSync(fd)
  }
  return body
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[^]*?-----END [^-]*PRIVATE KEY-----/g, '[redacted]')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '[email]')
    .replace(/\b(?:0x)?[\da-f]{64,}\b|\b[A-Za-z\d]{48,}\b/gi, '[redacted]')
    .replace(/\b([\w.-]*(?:password|passwd|secret|mnemonic|private[_-]?key|api[_-]?key|token)\s*["']?\s*[:=]\s*)["']?[^\s,;}`]+/gi, '$1[redacted]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
}

function linesOf(body) {
  const lines = []
  let fence = null
  for (const line of body.replace(/^---\n[^]*?\n---\n/, '').split('\n')) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = null
    } else if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
      fence = line.trim().match(/^`+|^~+/)[0]
    } else if (line.trim()) lines.push(line)
  }
  return lines
}

function summarize(id, lines) {
  const headings = [], snippets = []
  let title, needText = true
  for (const line of lines) {
    const h = line.match(heading)
    if (h) {
      const label = plain(h[2])
      if (!title && h[1] === '#') title = label
      else headings.push(label)
      needText = true
    } else if (needText && !/^\s*(?:\||<!--|---)/.test(line)) {
      snippets.push(shorten(plain(line), 120))
      needText = false
    }
  }
  title ||= isIndex(id) && dirname(id) !== '.' ? basename(dirname(id)) : stem(id)
  return { title, text: [...new Set(headings), ...new Set(snippets)].join('\n') }
}

function routes(id, lines, ids, indexes) {
  const edges = [], menu = []
  let section = '', lastSection = ''
  function target(ref) {
    if (/^[a-z]+:|^\//i.test(ref)) return
    const file = ref.split(/[?#]/)[0]
    if (!file) return
    let decoded
    try { decoded = decodeURIComponent(file) } catch { return }
    if (/^[a-z]+:|^\/|[\\\0]/i.test(decoded)) return
    const dest = join(dirname(id), decoded).replace(/\/$/, '')
    if (dest === '..' || dest.startsWith('../')) return
    const key = ids.has(dest) ? dest : indexes.get(dest)
    if (key !== id) return key
  }
  for (const line of lines) {
    const h = line.match(heading)
    if (h) section = line
    const found = []
    const add = (ref, label) => {
      const dest = target(ref)
      if (dest) found.push({ dest, label, anchor: ref.split('#')[1] || '' })
    }
    const rest = line.replace(link, (_, label, ref) => {
      add(ref, label)
      return ' '
    })
    for (const [ref] of rest.matchAll(/(?:[.\w\p{Script=Han}-]+\/)*[\w\p{Script=Han}.-]+\.(?:md|markdown)\b/giu)) add(ref, '')
    if (line.startsWith('|')) {
      for (const [, folder] of rest.matchAll(/`([\w./-]+)`/g)) {
        if (!markdown.test(folder)) add(folder, folder)
      }
    }
    if (!found.length) continue
    if (section !== lastSection) menu.push(section)
    lastSection = section
    if (line !== section) menu.push(line)
    const note = found.length === 1 ? rest : line.startsWith('|') ? rest.split('|')[1] : ''
    for (const edge of found) edges.push({ ...edge, note, section })
  }
  return { edges, menu: menu.join('\n') }
}

function directoryTitles(id, byId, indexes) {
  const path = []
  let dir = ''
  for (const part of id.split('/').slice(0, -1)) {
    dir = join(dir, part)
    const index = indexes.get(dir)
    path.push(index !== id && byId.get(index)?.title || part)
  }
  return path
}

function coverage(rows, pages, first) {
  const reachable = new Set(first)
  const direct = new Set()
  for (const id of reachable) {
    for (const { dest } of pages.get(id).edges) {
      reachable.add(dest)
      if (first.includes(id)) direct.add(dest)
    }
  }
  return {
    documents: rows.length,
    links: rows.reduce((n, r) => n + r.links.length, 0),
    direct: direct.size,
    reachable: reachable.size,
    bytes: rows.reduce((n, r) => n + r.bytes, 0)
  }
}

export function loadCorpus(root) {
  if (typeof root !== 'string' || !root.trim()) throw Error('请明确指定文档目录')
  root = resolve(root)
  if (excluded(localName(root)) || !lstatSync(root).isDirectory()) throw Error('请选择可读取的普通文档目录')
  root = realpathSync(root)
  const ids = new Set(documents(root))
  if (!ids.size) throw Error('目录中没有可读取的 Markdown 文档')
  const indexes = new Map()
  for (const id of ids) {
    if (isIndex(id) && (!indexes.has(dirname(id)) || /^readme\./i.test(basename(id)))) indexes.set(dirname(id), id)
  }
  const first = [...ids].filter(id => dirname(id) === '.' && isIndex(id))
  const rows = [], pages = new Map()
  for (const id of ids) {
    const body = read(root, id)
    const lines = linesOf(body)
    const { edges, menu } = routes(id, lines, ids, indexes)
    const links = [...new Set(edges.map(e => e.dest))]
    pages.set(id, { edges, read: first.includes(id) ? body : menu })
    rows.push({ id, ...summarize(id, lines), excerpt: shorten(body, 400), lines, paragraphs: lines.map(plain), links, bytes: Buffer.byteLength(body) })
  }
  const byId = new Map(rows.map(r => [r.id, r]))
  for (const row of rows) row.path = directoryTitles(row.id, byId, indexes)
  return { rows, pages, first, stats: coverage(rows, pages, first) }
}

function terms(s) {
  const result = new Map()
  for (const [part] of s.normalize('NFKC').matchAll(/[a-z0-9]+|\p{Script=Han}+/giu)) {
    if (/^[a-z0-9]/i.test(part)) {
      result.set(part.toLowerCase(), part.length < 2 ? .25 : 2)
      for (const w of part.split(/(?<=[a-z])(?=[A-Z])/)) {
        if (w !== part && w.length > 1) result.set(w.toLowerCase(), .75)
      }
    } else {
      for (let i = 0; i < part.length; i++) {
        result.set(part[i], .12)
        if (i > 0) result.set(part.slice(i - 1, i + 1), 1)
      }
    }
  }
  return result
}

function features(edge) {
  const weighted = new Map()
  const fields = [[edge.section, .2], [edge.note, .55], [dirname(edge.dest), .6],
    [stem(edge.dest), .85], [edge.anchor, .9], [edge.label, 1]]
  for (const [s, weight] of fields) for (const term of terms(s).keys()) weighted.set(term, weight)
  return weighted
}

function rank(visible, query) {
  const freq = new Map()
  for (const fields of visible.values()) {
    for (const t of query.keys()) if (fields.has(t)) freq.set(t, (freq.get(t) || 0) + 1)
  }
  const sorted = []
  for (const [id, fields] of visible) {
    let score = 0
    for (const [t, w] of query) {
      if (fields.has(t)) score += w * fields.get(t) * Math.log1p(visible.size / freq.get(t)) / Math.log1p(visible.size)
    }
    if (score >= .4) sorted.push({ id, score })
  }
  return sorted.sort((a, b) => b.score - a.score)
}

export function navigate({ rows, pages, first }, q, limit = 3) {
  const reads = [rows.map(r => r.id + ' ' + r.title).join('\n')], readIds = []
  const visible = new Map(rows.map(({ id, title }) => [
    id, features({ dest: id, label: title, section: '', note: '', anchor: '' })
  ]))
  const query = terms(q)
  function open(id) {
    if (readIds.includes(id) || !pages.has(id)) return
    const page = pages.get(id)
    reads.push(page.read)
    readIds.push(id)
    for (const edge of page.edges) {
      const fields = visible.get(edge.dest) || new Map()
      edge.features ??= features(edge)
      for (const [term, weight] of edge.features) fields.set(term, Math.max(fields.get(term) || 0, weight))
      visible.set(edge.dest, fields)
    }
  }
  first.forEach(open)
  let ranked = rank(visible, query)
  if (!ranked.length || ranked[0].score < 1.5 || ranked[1]?.score >= ranked[0].score * .75) {
    const branches = ranked.filter(({ id, score }) =>
      score >= ranked[0].score / 2 && !readIds.includes(id) && pages.get(id).edges.length)
    for (const { id } of branches.slice(0, 2)) open(id)
    ranked = rank(visible, query)
  }
  return { ids: ranked.slice(0, limit).map(x => x.id), reads, readIds }
}

export function indexPassages(rows) {
  const index=new Map(), chunks=[]
  for (const [i,row] of rows.entries()) {
    let section='', text='', from, to
    function flush() {
      if (!text) return
      const body=section+' '+text
      const words=terms(row.title+' '+body)
      const j=chunks.push({i,body,from,to,norm:1/(.8+.2*words.size/220)})-1
      for (const term of words.keys()) {
        if (!index.has(term)) index.set(term,{ids:[],last:-1,df:0})
        const item=index.get(term)
        item.ids.push(j)
        if (item.last!==i) {item.df++;item.last=i}
      }
      text=''
    }
    for (const [number,line] of row.paragraphs.entries()) {
      if (heading.test(line)) {flush();section=line;continue}
      if (text.length+line.length>260) flush()
      for (let start=0;start<line.length;start+=260) {
        if (start) flush()
        if (!text) from=number
        to=number
        text+=' '+line.slice(start,start+260)
      }
    }
    flush()
  }
  return query=>{
    const scores=new Float64Array(chunks.length)
    for (const [term,weight] of terms(query)) {
      const item=index.get(term)
      if (!item) continue
      const value=weight*Math.log1p(rows.length/item.df)
      for (const j of item.ids) scores[j]+=value
    }
    const best=rows.map(()=>({score:0,passage:''}))
    for (const [j,{i,body,norm,from,to}] of chunks.entries()) {
      const score=scores[j]*norm
      if (score>best[i].score) best[i]={score,passage:body,from,to}
    }
    return best
  }
}

function snippet(row, { from, to }, query, requireMatch = false) {
  const lines = row.lines ?? row.paragraphs
  const width = 96
  let best = '', peak = requireMatch ? 0 : -1
  for (let i = from ?? 0; i <= (to ?? lines.length - 1); i++) {
    const line = lines[i].trim()
    if (!line || heading.test(line) || /^(?:<!--|[|:\s-]+$)/.test(line)) continue
    const chars = Array.from(line)
    for (let j = 0; ; j += width / 2) {
      const start = Math.max(0, Math.min(j, chars.length - width))
      const text = chars.slice(start, start + width).join('')
      let score = 0
      for (const term of terms(plain(text)).keys()) score += query.get(term) ?? 0
      if (score > peak) { best = text; peak = score }
      if (start + width >= chars.length) break
    }
    if (from === undefined) break
  }
  return best
}

function prefetch(subject, rows, chunks, top) {
  const links = new Set(rows[top[0].i].links)
  const query = terms(subject.replace(/哪些|什么|怎么|如何|需要|\b(?:what|which|how|does|the|and|on|of|to|is)\b/gi, ' '))
  for (const word of query.keys()) if (word.length < 2) query.delete(word)
  const found = []
  if (!links.size || !query.size) return found
  for (const { id, i } of top.slice(3)) {
    if (!links.has(id) || !chunks[i].score) continue
    const text = snippet(rows[i], chunks[i], query, true)
    if (text) found.push({ node: id, snippet: text })
    if (found.length === 2) break
  }
  return found
}

export function indexAuto({ rows, pages }, match = indexPassages(rows)) {
  const folders = new Map(), fields = new Map(), names = new Map()
  const normalize = s => s.normalize('NFKC').trim().toLowerCase().replaceAll('\\', '/')
  function add(vector, text, weight) {
    for (const word of terms(text).keys()) vector.set(word, Math.max(vector.get(word) ?? 0, weight))
  }
  for (const { id, title, path } of rows) {
    const folder = dirname(id)
    if (!folders.has(folder)) folders.set(folder, new Map())
    add(folders.get(folder), [folder, ...path].join(' '), .55)
    fields.set(id, new Map())
    add(fields.get(id), title + ' ' + stem(id), 1)
    for (const name of [id, title, basename(id)].map(normalize)) {
      if (!names.has(name)) names.set(name, new Set())
      names.get(name).add(id)
    }
  }
  for (const page of pages.values()) {
    for (const { dest, label, anchor } of page.edges) {
      if (fields.has(dest)) add(fields.get(dest), label + ' ' + anchor, .85)
    }
  }
  const unit = Math.log1p(rows.length)
  return async (q, rerank) => {
    const query = terms(q)
    const chunks = match(q)
    const exact = names.get(normalize(q))
    const directories = new Map(rank(folders, query).map(r => [r.id, r.score]))
    const guides = new Map(rank(fields, query).map(r => [r.id, r.score]))
    const peak = Math.max(...chunks.map(r => r.score)) / unit
    const scores = rows.map(({ id }, i) => {
      const local = guides.get(id) ?? 0
      const folder = directories.get(dirname(id)) ?? 0
      const guide = local + (local || chunks[i].score || isIndex(id) ? folder : 0)
      const score = chunks[i].score / unit + .12 * Math.min(guide, peak || guide)
      return { id, i, score }
    })
    const order = (a, b) => b.score - a.score
    let top = scores.filter(r => r.score > 0).sort(order)
    let stats = { route: 'passages' }
    const weak = peak < .85
    const tied = exact?.size > 1 || (peak < 1.6 && top.length > 1 && top[1].score >= .9 * top[0].score)
    const subject = q.replace(/影响|依赖|涉及|关联|联动|牵涉|上下游|还要|一起改|波及|\b(?:impact|depend)\w*/gi, ' ')
    const related = subject !== q
    if (exact?.size === 1) {
      top = scores.filter(r => exact.has(r.id))
      stats = { route: 'exact' }
    } else if (query.size && (weak || tied || related)) {
      let model
      try { model = await rerank(chunks, scores) } catch { model = null }
      if (model?.stats.reranked) {
        const bonus = new Map(model.result.hits.map(({ node }, i) => [node, (weak ? 1 : .3) / (i + 1)]))
        for (const row of scores) row.score += bonus.get(row.id) ?? 0
        top = scores.filter(r => r.score > 0).sort(order)
        stats = { ...model.stats, modelRoute: model.stats.route, route: 'adaptive' }
      } else stats = { ...model?.stats, route: 'fallback' }
    }
    const hits = top.slice(0, 3).map(({ i }) => {
      const row = rows[i]
      return { node: row.id, path: [...row.path, row.title], snippet: snippet(row, chunks[i], query) }
    })
    const result = { hits, route: stats.route }
    const prefetched = related && hits.length ? prefetch(subject, rows, chunks, top) : []
    if (prefetched.length) result.evidence = { prefetched }
    stats.prefetched = prefetched.length
    return { result, stats }
  }
}
