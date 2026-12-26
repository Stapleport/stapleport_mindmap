import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import ts from 'typescript'
import { inspectSource } from './project-index.mjs'
import { mapTitles, modules, scopes, architecture as components, anchor, impact, auditScope } from './src/core/project/v2-project.ts'
import { createTask } from './src/core/audit/audit.ts'
import { validate } from './src/core/audit/audit-report.ts'

const root = fileURLToPath(new URL('.',import.meta.url))
const hash = text => createHash('sha256').update(text).digest('hex')
export const fingerprint = files => hash(JSON.stringify(files.map(f=>[f.path,f.digest])))
// Directory ownership and implementation layers are independent constraints.
const layout = {
  'app/bk': {入口:'tools'},
  'app': {入口:'main desk workbench trace reader'},
  'core/board': {模型:'desk-data', 逻辑:'map-outline preconfirm workspace workspace-api locate', 存取:'desk-store remote'},
  'core/project': {模型:'v2-project rules'},
  'core/audit': {模型:'audit audit-report'},
  'shared/ui': {逻辑:'palette preference',界面:'ui controls dialog navigation theme'},
  'mod/reading': {模型:'tree sample', 逻辑:'library', 界面:'desk-map'},
  'mod/reading/canvas': {逻辑:'context geometry focus catalog-layout', 界面:'paint picker'},
  'mod/reading/guide': {逻辑:'reading agent-reading', 界面:'question-map'},
  'mod/windows': {模型:'window-layout', 存取:'desk-sync', 界面:'desk-windows'},
  'mod/engineering': {逻辑:'logic-tree',界面:'v2-panel v2-columns studio'},
  'mod/engineering/trace': {逻辑:'evidence', 界面:'desk-source'},
  'mod/audit': {存取:'audit-example audit-files', 界面:'desk-task desk-audit'},
  'mod/decisions': {界面:'desk-review editing confirmation records comparison'},
  'mod/delivery': {逻辑:'map-reviews', 界面:'desk-dialogs workspace-panel'}
}
const layers = ['模型','逻辑','存取','界面','入口']
const registered = new Map()
for (const [dir,groups] of Object.entries(layout))
  for (const [layer,names] of Object.entries(groups))
    for (const name of names.split(' ')) registered.set('src/'+dir+'/'+name+'.ts',layer)

// The shell wires features together. Only these specific read APIs cross features.
const interfaces = new Map([
  ['audit',['delivery/map-reviews.ts','reading/guide/reading.ts','reading/guide/question-map.ts']],
  ['reading',['delivery/map-reviews.ts']],
  ['windows',['reading/guide/reading.ts']]
])
function allows(from, to) {
  if (!from.startsWith('src/') || !to.startsWith('src/')) return true
  const [,area,domain] = from.split('/')
  const [,other,target] = to.split('/')
  if (area==='app' || other==='core') return true
  if (area==='core') return false
  if (other==='shared') return true
  return area==='mod' && other==='mod' && (domain===target || interfaces.get(domain)?.includes(to.slice('src/mod/'.length)))
}
function layerOf(path) {
  if (path.endsWith('.md')) return '文档'
  if (path.startsWith('test/')) return '测试'
  if (path.startsWith('examples/')) return '样本'
  if (path.endsWith('.html')) return '页面'
  if (!path.startsWith('src/')) return '工具'
  if (!Object.hasOwn(layout,dirname(path).slice(4))) return
  if (path.endsWith('.css')) return '样式'
  if (path.endsWith('.json') || path.endsWith('.d.ts')) return '数据'
  return registered.get(path)
}
function imports(path, text) {
  const refs = new Set()
  const add = specifier => {
    // ES modules may use a URL query or fragment for a separate instance of the same file.
    const [name] = specifier.split(/[?#]/,1)
    if (name.startsWith('.')) refs.add(join(dirname(path),name))
    if (name.startsWith('/src/')) refs.add(name.slice(1))
  }
  if (path.endsWith('.html')) {
    for (const m of text.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)) add(m[1])
  } else if (/\.[cm]?[jt]sx?$/.test(path)) {
    const file = ts.createSourceFile(path,text,ts.ScriptTarget.Latest)
    function walk(n) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
        const clause = n.importClause
        if (!n.isTypeOnly && !clause?.isTypeOnly && n.moduleSpecifier &&
            !(!clause?.name && clause?.namedBindings?.elements?.length && clause.namedBindings.elements.every(x=>x.isTypeOnly)))
          add(n.moduleSpecifier.text)
      }
      if (ts.isCallExpression(n) && n.expression.kind===ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) add(n.arguments[0].text)
      ts.forEachChild(n,walk)
    }
    walk(file)
  }
  return [...refs]
}
export function validateIndex(files) {
  const index = new Map(files.map(f=>[f.path,f]))
  const seen = new Set(), stack = new Set()
  function visit(f) {
    if (stack.has(f.path)) throw Error('循环依赖 '+[...stack,f.path].join(' → '))
    if (seen.has(f.path)) return
    stack.add(f.path)
    if (f.path.startsWith('src/')) {
      if (!f.layer || layerOf(f.path)!==f.layer) throw Error('源码目录与分层不符 '+f.path)
      if (f.path.startsWith('src/mod/') && !modules.find(m=>m.id===f.path.split('/')[2])?.files.includes(f.path))
        throw Error('模块目录与归属不符 '+f.path)
    }
    if (!f.layer || !modules.some(m=>m.files.includes(f.path)||m.tests.includes(f.path))) throw Error('文件尚未分层或关联模块 '+f.path)
    for (const path of f.imports) {
      const target = index.get(path)
      if (!target) throw Error('未索引依赖 '+f.path+' → '+path)
      const rank = layers.indexOf(f.layer)
      if (rank>=0 && (layers.indexOf(target.layer)>rank || ['工具','页面','测试'].includes(target.layer) ||
        (rank<3 && ['样式','样本'].includes(target.layer)))) throw Error('逆向依赖 '+f.path+' → '+path)
      if (!allows(f.path,path)) throw Error('跨目录引用未开放 '+f.path+' → '+path)
      visit(target)
    }
    stack.delete(f.path)
    seen.add(f.path)
  }
  files.forEach(visit)
  for (const path of registered.keys()) if (!index.has(path)) throw Error('分层登记缺少文件 '+path)
  for (const m of scopes) {
    for (const path of [...m.files,...m.tests]) if (!index.has(path)) throw Error(m.id+' 缺少文件 '+path)
    for (const c of m.checks) {
      if (!m.files.includes(c[2])) throw Error(m.id+' 未关联 '+c[2])
      anchor(files,c)
    }
  }
  return files
}
const read = path => readFileSync(root+path,'utf8')
export function buildIndex() {
  const paths = readdirSync(root).filter(p=>/\.(?:html|[cm]?[jt]sx?)$/.test(p)).concat(
    'desktop/logo.png','desktop/logo.ico','desktop/logo.icns','desktop/main.mjs','desktop/ssh.mjs','desktop/connection.mjs','desktop/preload.cjs','desktop/launcher.html','desktop/launcher.css','desktop/launcher.js','desktop/package.json','desktop/build.mjs',
    'THEMES.md','benchmark/evaluate.mjs','benchmark/engine.mjs','benchmark/profiles.mjs','benchmark/agent-trial.mjs','benchmark/sp-corpus.mjs','benchmark/fresh.json','benchmark/compare.mjs','benchmark/blind.json','benchmark/known.json','server/search/install.py','server/search/vectors.py',
    'package.json','package-lock.json','tsconfig.json','.gitignore','skills/mindmap-workspace/SKILL.md','README.md','PLAN.md','README.zh-CN.md','SECURITY.md','CONTRIBUTING.md','benchmark/README.md','desktop/README.md','CHANGELOG.md','LICENSE','NOTICE','wrangler.jsonc','AGENT-GUIDE.md',
    'examples/agent-audit.md','examples/agent-system.md','examples/mindmap-v2.md','examples/mindmap-v2-view.md','examples/windows-audit.md')
  for (const dir of ['src','examples','test','server']) {
    for (const name of readdirSync(root+dir,{recursive:true}))
      if (/\.(?:[cm]?[jt]sx?|html|css|json)$/.test(name)) paths.push(dir+'/'+name)
  }
  return validateIndex(paths.sort().map(path=>{
    if (/\.(png|ico|icns)$/.test(path)) return {path,layer:layerOf(path),imports:[],symbols:[],digest:hash(readFileSync(root+path))}
    const text = read(path)
    const {digest,symbols} = /\.[cm]?[jt]sx?$/.test(path) ? inspectSource(text) : {digest:hash(text),symbols:[]}
    return {path,layer:layerOf(path),imports:imports(path,text),symbols,digest}
  }))
}
export function moduleTask(files,m) {
  const {doc,goal,criteria} = auditScope(files,m,m.id)
  const paths = new Set([...m.checks.map(c=>c[2]),...m.tests])
  return createTask({mode:'audit',board:'v2',node:m.id,base:0,path:mapTitles.v2+' / '+m.label,goal,criteria},
    [doc,...[...paths].map(name=>({name,text:read(name)}))])
}
export function publishedReview(task,result) {
  if (result.id!==task.id) return null
  const {summary,checks,gaps,next} = validate(task,result)
  // The browser receives file and line references, never the source packet.
  return {summary,gaps,next,checks:checks.map(({expected,claim,retest,refs})=>({
    expected,claim,retest,locations:refs.map(({section,line})=>({
      path:task.docs[Number(section.slice(1).split('.')[0])-1].name,line
    }))
  }))}
}
export const architecture = {
  name:'mindmap-architecture',
  resolveId(id) { if (id==='virtual:v2-index') return '\0'+id },
  async load(id) {
    if (id!=='\0virtual:v2-index') return
    const files = buildIndex()
    if (process.env.MINDMAP_TEST_RUN) {
      const {passed,fingerprint:expected} = JSON.parse(process.env.MINDMAP_TEST_RUN)
      if (expected!==fingerprint(files)) throw Error('测试期间源码变化，请重新验证')
      for (const f of files) if (passed[f.path]) f.passed = passed[f.path]
    }
    for (const f of files) this.addWatchFile(root+f.path)
    const reviews = {}
    for (const m of modules) if (m.review)
      reviews[m.id] = publishedReview(await moduleTask(files,m),JSON.parse(read(m.review)))
    return 'export const reviews = '+JSON.stringify(reviews)+'; export default '+JSON.stringify(files)
  }
}
async function run([command,id]) {
  const files = buildIndex()
  if (!command) return console.log(components.length+' 个架构组件 · '+modules.length+' 个模块 · '+files.length+' 个文件 · 分层检查通过')
  if (command==='--task') {
    const m = scopes.find(m=>m.id===id)
    if (!m) throw Error('请选择组件或模块 '+scopes.map(m=>m.id).join(' / '))
    return console.log(JSON.stringify(await moduleTask(files,m)))
  }
  const file = files.find(f=>f.path===command)
  if (!file) throw Error('找不到工程文件 '+command)
  const {direct,related,callers,tests} = impact(files,command)
  console.log(JSON.stringify({file,callers,modules:direct.map(m=>({id:m.id,goal:m.goal,checks:m.checks})),
    review:related.map(m=>m.id),tests},null,2))
}
if (import.meta.main) await run(process.argv.slice(2))
