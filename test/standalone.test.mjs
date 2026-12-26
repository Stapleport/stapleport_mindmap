import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderPlan, loopbackGuard } from '../standalone.mjs'

test('独立计划书生成唯一锚点，保留工作台入口并过滤危险链接和 HTML', () => {
  const html = renderPlan([
    '# 计划书', '## 概览', '## 概览', '## 概览 1',
    '[工作台](./desk.html?board=v2&node=root)',
    '[章节](#概览)', '[链接](https://example.org/)',
    '[脚本](javascript:alert(1))', '[本机](file:///tmp/test)', '<script>alert(1)</script>'
  ].join('\n'))
  const ids = [...html.matchAll(/<h2 id="([^"]+)"/g)].map(match => match[1])
  assert.equal(new Set(ids).size, 3)
  assert.match(html, /href="\.\/desk\.html\?board=v2&amp;node=root"/)
  assert.match(html, /href="https:\/\/example.org\/"/)
  assert.match(html, /href="#/)
  assert.doesNotMatch(html, /<script|href="(?:javascript|file):/i)
  assert.match(html, /&lt;script&gt;/)
})

test('独立生产构建对代码、样式与静态资源检查回环地址，允许命令行工具动态绑定端口', () => {
  const check = (path, file) => loopbackGuard.generateBundle({}, { [path]: file })
  assert.throws(() => check('app.js', { type: 'chunk', code: 'const rpc = "http://localhost:8545"' }), /app\.js/)
  assert.throws(() => check('index.html', { source: '<a href="http://[::1]/">' }), /index\.html/)
  assert.throws(() => check('app.css', { source: 'url(https://127.0.0.1/test)' }), /app\.css/)
  assert.throws(() => check('rpc.json', { source: Buffer.from('["127.0.0.1:8545"]') }), /rpc\.json/)
  check('workspace.mjs', { source: 'server.listen(0, "127.0.0.1"); "http://127.0.0.1:"+port' })
})
