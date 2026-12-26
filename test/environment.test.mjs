import assert from 'node:assert/strict'
import { createServer as httpServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { createServer } from 'vite'
import config from '../vite.config.mjs'

test('开发与预览只用本机专用端口，禁止自动换端口', () => {
  for (const endpoint of [config.server, config.preview]) {
    assert.equal(endpoint.host, '127.0.0.1')
    assert.equal(endpoint.port, 8742)
    assert.equal(endpoint.strictPort, true)
    assert.equal(endpoint.proxy, undefined)
  }
  assert.equal(config.server.fs.strict, true)
  assert.deepEqual(config.server.fs.allow, [new URL('../', import.meta.url).pathname])
})

test('独立起服能打开计划书，旧版接口与实例不可用', async t => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, preTransformRequests: false, hmr: false }, logLevel: 'error' })
  t.after(() => vite.close())
  const server = httpServer(vite.middlewares)
  server.listen(0, config.server.host)
  await once(server, 'listening')
  t.after(() => server.close())
  const { address, port } = server.address()
  assert.equal(address, '127.0.0.1')
  const url = 'http://' + address + ':' + port
  const home = await fetch(url)
  assert.equal(home.status, 200)
  assert.match(await home.text(), /desk\.html/)
  const desk = await fetch(url + '/desk.html')
  assert.equal(desk.status, 200)
  assert.match(await desk.text(), /回看结果/)
  const trace = await fetch(url + '/trace.html')
  assert.equal(trace.status, 200)
  assert.match(await trace.text(), /工程互查/)
  const page = await fetch(url + '/plan.html')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /<h1 [^>]*>脑图工具 V2 · 计划书<\/h1>/)
  const ids = [...html.matchAll(/<h2 id="([^"]+)"/g)].map(match => match[1])
  assert.ok(ids.length > 0)
  assert.equal(new Set(ids).size, ids.length)
  assert.doesNotMatch(html, /<plan-body>|<plan-intro>|:8741|https?:\/\/mindmap\.(?!stapleport\.com\/)/)
  for (const path of ['/api/maps', '/mindmaps/system/mindmap.js', '/history/system/mindmap/meta.json']) {
    const response = await fetch(url + path)
    assert.equal(response.status, 404)
  }
})

test('公开构建屏蔽连接代码和服务标记，只有显式 host 构建使用工程入口', () => {
  const offline=config.plugins.find(p=>p.name==='browser-only')
  assert.ok(offline.apply({},{command:'build',mode:'production'}))
  assert.ok(offline.apply({},{command:'serve',mode:'host'}))
  assert.ok(!offline.apply({},{command:'build',mode:'host'}))
  assert.match(offline.load('/project/src/core/board/remote.ts'),/remote=false/)
  for (const code of ['/api/workspace','mindmap-service','mindmap.connection','__mindmap_agent','mindmap://project'])
    assert.throws(()=>offline.generateBundle({},{app:{fileName:'desk.js',type:'chunk',code}}),/公开构建/)
  const agent=config.plugins.find(p=>p.name==='mindmap-agent')
  assert.ok(!agent.apply({},{command:'serve',mode:'development'}))
  assert.ok(!agent.apply({},{command:'serve',mode:'bk',isPreview:true}))
  assert.ok(agent.apply({},{command:'serve',mode:'bk'}))
})

test('公网构建拒绝目录选择、拖放目录和旧的目录清单，保留单文件工程包', () => {
  const offline=config.plugins.find(p=>p.name==='browser-only')
  const check=file=>offline.generateBundle({},{app:file})
  for (const code of ['showDirectoryPicker','webkitdirectory','webkitRelativePath','getAsFileSystemHandle',
    'webkitGetAsEntry','getDirectoryHandle','mindmap.source.'])
    assert.throws(()=>check({fileName:'desk.js',type:'chunk',code}),/目录访问/)
  assert.throws(()=>check({fileName:'desk.html',type:'asset',source:'<input type="file" webkitdirectory>'}),/目录访问/)
  check({fileName:'desk.html',type:'asset',source:'<input type="file" accept=".json">'})
})
