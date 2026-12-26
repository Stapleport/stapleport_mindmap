import { buildSync } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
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
  ['workspace.mjs',buildSync({entryPoints:[root+'workspace.mjs'],define:{document:'undefined',__VECTOR_WORKER__:JSON.stringify(readFileSync(root+'server/search/vectors.py','utf8'))},platform:'node',format:'esm',bundle:true,minify:true,write:false}).outputFiles[0].text],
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
// Both transports render the same controls. Only the entry module decides
// where the project comes from and how a user action is submitted.
const workbench = {
  name: 'shared-workbench',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      const slot = '<workbench-shell></workbench-shell>'
      if (!html.includes(slot)) return
      const source = readFileSync(root+'desk.html','utf8')
      const body = source.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]
      if (!body) throw Error('工作台模板缺失')
      return html.replace(slot,()=>body)
    }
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

function checkPublicAsset(name,source) {
  if (/\/api\/workspace|mindmap-service|mindmap\.connection|__mindmap_agent|mindmap:\/\/project/.test(source))
    throw Error('公开构建含连接代码 '+name)
  if (/showDirectoryPicker|webkitDirectory|webkitRelativePath|getAsFileSystemHandle|webkitGetAsEntry|getDirectoryHandle|mindmap\.source\./i.test(source))
    throw Error('公开构建含目录访问代码 '+name)
}

// The public workbench must stay offline even with a forged service meta tag.
const offline = {
  name:'browser-only', enforce:'pre',
  apply:(_,env)=>env.mode!=='host' || env.command!=='build',
  load(id) {
    if (id.replaceAll('\\','/').endsWith('/src/core/board/remote.ts')) return `
      export const remote=false, ssh=false, source='本机'
      export class RemoteError extends Error {}
      export async function request(){throw new RemoteError('浏览器本地模式')}
      export const connect=request`
  },
  generateBundle(_,bundle) {
    for (const file of Object.values(bundle)) {
      if (!/\.(?:m?js|html)$/.test(file.fileName)) continue
      const source=file.type==='chunk'?file.code:String(file.source)
      checkPublicAsset(file.fileName,source)
    }
  },
  // Vite also copies static pages and emits HTML after the pre-build hook.
  writeBundle({dir}) {
    for (const name of readdirSync(dir,{recursive:true})) {
      if (/\.(?:m?js|html)$/i.test(name)) checkPublicAsset(name,readFileSync(join(dir,name),'utf8'))
    }
  }
}
const host = {
  name:'host-only', apply:(_,env)=>env.command==='build' && env.mode==='host',
  config:()=>({publicDir:false,build:{outDir:'dist-host'}}),
  options(options) { options.input=[root+'desk.html'] }
}
const agent = {...agentPlugin,apply:(_,env)=>env.command==='serve' && !env.isPreview && env.mode==='bk'}
export default {
  plugins: [offline, host, workbench, distribution, agent, reader, projects, architecture, loopbackGuard, pages],
  resolve: { alias: { 'virtual:mindmap-tabs.css': tabs } },
  base: './',
  appType: 'mpa',
  build: { modulePreload: false, rollupOptions: { input: [root + 'index.html', root + 'plan.html', root + 'trace.html', root + 'git.html', root + 'desk.html'] } },
  publicDir: 'site',
  envDir: false,
  server: { ...local, fs: { strict: true, allow: [root] } },
  preview: local
}
