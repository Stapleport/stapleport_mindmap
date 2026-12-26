import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({ html: false }).disable('image')
markdown.validateLink = href => /^(?:https?:\/\/|mailto:|#|\.\/desk\.html(?:[?#]|$))/i.test(href)

export function renderPlan(source) {
  const tokens = markdown.parse(source, {})
  const ids = new Set()
  for (const [i, token] of tokens.entries()) {
    if (token.type !== 'heading_open') continue
    const title = tokens[i + 1].content.toLowerCase()
    const base = title.match(/[\p{L}\p{N}]+/gu)?.join('-') || 'section'
    let id = base
    for (let n = 1; ids.has(id); n++) id = base + '-' + n
    ids.add(id)
    token.attrSet('id', id)
  }
  return markdown.renderer.render(tokens, markdown.options, {})
}

const host = String.raw`(?:localhost|127\.0\.0\.1|\[::1\])`
const loopback = new RegExp([
  String.raw`["'\x60](?:https?:)?//` + host + String.raw`(?=:\d|[/?#"' \x60])`,
  String.raw`["'\x60]` + host + String.raw`:\d`,
  String.raw`url\(\s*["']?(?:(?:https?:)?//)?` + host + String.raw`(?=[:/?#'")\s])`
].join('|'), 'i')

export const loopbackGuard = {
  name: 'assert-no-loopback-rpc',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    for (const [path, file] of Object.entries(bundle)) {
      if (!/\.(?:[cm]?js|css|html|json)$/.test(path)) continue
      const source = file.type === 'chunk' ? file.code : Buffer.from(file.source).toString()
      if (loopback.test(source)) throw Error('生产构建含本机地址 ' + path)
    }
  }
}
