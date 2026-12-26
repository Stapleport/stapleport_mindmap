import { buildSync } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderPlan, loopbackGuard } from './standalone.mjs'
import { projects } from './project-index.mjs'
import { agentPlugin } from './agent-bridge.mjs'
import { architecture } from './architecture.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const plan = fileURLToPath(new URL('PLAN.md', import.meta.url))
const local = { host: '127.0.0.1', port: 8742, strictPort: true }
const tabs = root + 'src/app/tabs.css'

const reader = {
  name: 'mindmap-plan',
  handleHotUpdate({ file, server }) {
    if (file === plan) {
      server.ws.send({ type: 'full-reload' })
      return []
    }
  },
  transformIndexHtml(html) {
    if (!html.includes("<plan-intro>")) return html
    const text = readFileSync(plan, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    const body = renderPlan(text)
    const start = body.indexOf('<h2 ')
    if (start < 0) throw new Error('计划书缺少章节')
    return html.replace('<plan-intro></plan-intro>', () => body.slice(0, start))
      .replace('<plan-body></plan-body>', () => body.slice(start))
  }
}

const tools = new Map()
const kit = {}
for (const [name,source] of [
  ['workspace.mjs',buildSync({entryPoints:[root+'workspace.mjs'],define:{__VECTOR_WORKER__:JSON.stringify(readFileSync(root+'server/search/vectors.py','utf8'))},platform:'node',format:'esm',bundle:true,minify:true,write:false}).outputFiles[0].text],
  ['SKILL.md',readFileSync(root+'skills/mindmap-workspace/SKILL.md','utf8')],
  ['install.py',readFileSync(root+'server/search/install.py','utf8')]
]) {
  const file = 'assets/'+createHash('sha256').update(source).digest('hex').slice(0,16)+'-'+name
  tools.set(file,source)
  kit[name]='./'+file
}
const distribution = {
  name:'workspace-kit',
  config:()=>({define:{__WORKSPACE_KIT__:JSON.stringify(kit)}}),
  generateBundle() {
    for (const [fileName,source] of tools) this.emitFile({type:'asset',fileName,source})
  },
  configureServer(server) {
    for (const [file,source] of tools) server.middlewares.use('/'+file,(_req,res)=>res.end(source))
  }
}
const pages = {
  name: 'mindmap-public-pages',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (/^\/en\/(?:\?|$)/.test(req.url)) req.url = req.url.replace('/en/', '/en/index.html')
      next()
    })
  }
}

export default {
  plugins: [distribution, agentPlugin, reader, projects, architecture, loopbackGuard, pages],
  resolve: { alias: { 'virtual:mindmap-tabs.css': tabs } },
  base: './',
  appType: 'mpa',
  build: { modulePreload: false, rollupOptions: { input: [root + 'index.html', root + 'plan.html', root + 'trace.html', root + 'desk.html'] } },
  publicDir: 'site',
  envDir: false,
  server: { ...local, fs: { strict: true, allow: [root] } },
  preview: local
}
