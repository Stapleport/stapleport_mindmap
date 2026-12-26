// Each check has a stable node id and a concrete code entry point.
export type Check = [id:string, label:string, file:string, symbol:string]
export type Verification = { result:'通过'|'偏差', note:string, label:string, sources:Record<string,string> }
export type Module = {
  id:string, label:string, goal:string, checks:Check[], gap:string,
  files:string[], tests:string[], design:string, review?:string, dir?:string
}
export type SourceFile = {
  path:string, layer:string, imports:string[], digest:string, passed?:number,
  symbols:{name:string,start:number,end:number}[]
}
const src = (dir:string,list:string) => list.split(' ').map(name => 'src/'+dir+'/'+name+'.ts')
const tests = (list:string) => list.split(' ').map(name => 'test/' + name + '.test.mjs')
const purpose = 'system/mindmap-v2&node=0/0/0/'
const view = 'system/mindmap-v2-view&node=0/0/'
export const modules:Module[] = [
  {
    id:'reading', label:'脑图阅读与定位', goal:'从一张大图进入细节，还能找到来路吗？',
    checks:[
      ['focus','聚焦分支时保留来路和邻项','src/mod/reading/canvas/focus.ts','focusLayout'],
      ['questions','从问题和结论回到原文','src/mod/reading/guide/question-map.ts','questionMap'],
      ['width','按窗口余量排布各层','src/mod/reading/canvas/geometry.ts','arrangeColumns']
    ],
    gap:'仍需真人试读，记录漏看条件和返回找路的次数。',
    files:[
      ...src('mod/reading/canvas','focus context geometry paint picker'),
      ...src('mod/reading','desk-map tree sample library'),
      ...src('app','main'),
      ...src('mod/reading/guide','reading agent-reading question-map'),
      ...src('shared/ui','ui'),
      'index.html','src/mod/reading/canvas/graph.css','src/app/workspace.css','src/app/tabs.css','src/mod/reading/guide/reading.css'],
    tests:tests('reading library'), design:view+'0'
  },
  {
    id:'engineering', label:'业务与文件互查', goal:'从需求怎样找到实现？改共享文件时要复查哪些规则和测试？',
    checks:[
      ['files','按真实目录查文件或函数','src/mod/engineering/studio.ts','sourceTree'],
      ['locate','选业务节点，联动文件树与脑图','src/mod/engineering/studio.ts','studio'],
      ['reverse','从关联表反查同一文件的多条规则','src/core/project/v2-project.ts','fileTarget'],
      ['layers','检查文件归属、依赖方向和循环','architecture.mjs','validateIndex'],
      ['impact','从文件反查模块和验证范围','src/core/project/v2-project.ts','impact'],
      ['trace','示例 · 对照两版保存逻辑','src/mod/engineering/trace/evidence.ts','explore']
    ],
    gap:'静态依赖只能提示复查范围。跨仓调用和运行时行为还要单独取证。',
    files:[
      ...src('core/project','v2-project rules'),
      ...src('mod/engineering','v2-panel v2-columns studio projects.d'),
      ...src('mod/engineering/trace','evidence desk-source'),
      ...src('app','trace'),
      'architecture.mjs','project-index.mjs','src/mod/engineering/trace/trace.css','src/mod/engineering/v2.css','src/mod/engineering/studio.css','trace.html',
      ...['editor/v1','storage/v1','storage/v2'].map(path=>'examples/'+path+'/src/save.ts')],
    tests:tests('project trace'), design:purpose+'1/0'
  },
  {
    id:'decisions', label:'改图、确认与归档', goal:'需求变动时，如何看清影响、分批决定，以后还能找回原分支？',
    checks:[
      ['edit','加子节点、改文字，补备注或例外','src/mod/decisions/editing.ts','editing'],
      ['review','按功能、串行流程或额外处理选范围','src/mod/decisions/confirmation.ts','scopePanel'],
      ['hints','预标文件，区分已关联与可能涉及','src/core/board/preconfirm.ts','sourceHints'],
      ['compare','左右对照改动，保留上级和同级','src/mod/decisions/comparison.ts','compare'],
      ['accept','最终确认只写所选，余项留待下次','src/core/board/preconfirm.ts','remaining'],
      ['reject','拒绝保留原图，记录范围与理由','src/mod/decisions/confirmation.ts','rejectSelection'],
      ['archive','整支归档，保留原路径、下级和备注','src/core/board/desk-store.ts','park'],
      ['recover','从已归档预览恢复到原位','src/core/board/desk-store.ts','restore'],
      ['records','按类别查记录，撤销上次操作','src/mod/decisions/records.ts','history'],
      ['conflicts','旧稿冲突时保留两份内容','src/core/board/desk-store.ts','apply'],
      ['commit','保存后回读本机版本','src/core/board/desk-store.ts','commit']
    ],
    gap:'决定保存在当前工程。写回源码和发布仍要在工程内执行。',
    files:[
      ...src('app','desk'),
      ...src('core/board','desk-store desk-data preconfirm'),
      ...src('mod/decisions','desk-review editing confirmation records comparison'),'src/mod/decisions/confirmation.css',
      ...src('shared/ui','controls dialog theme palette'),'src/shared/ui/theme.css','test/theme.test.mjs','desk.html','src/app/desk.css','src/app/bk/tools.ts'],
    tests:tests('desk audit preconfirm'), design:purpose+'2/1'
  },
  {
    id:'delivery', label:'导入、导出与构建', goal:'如何保留原图、带走本机记录，并核对当前构建的工程索引？',
    checks:[
      ['import','导入副本保留原文和保护范围','src/core/board/desk-data.ts','snapshot'],
      ['export','导出大纲和记录，分享前检查历史','src/mod/delivery/desk-dialogs.ts','share'],
      ['original','核对原图审计的引用','src/mod/delivery/map-reviews.ts','loadReview'],
      ['workspace','从总图进入子图，汇总进展','src/core/board/workspace.ts','rollup'],
      ['workspace-files','按项目交换脑图和代码绑定','src/core/board/workspace.ts','pack'],
      ['workspace-api','按节点取材，提案交人确认','src/core/board/workspace-api.ts','invoke'],
      ['release','构建时重建工程索引','architecture.mjs','buildIndex']
    ],
    gap:'导入只处理支持的树结构。原图审计对应导入时的快照。',
    files:[
      ...src('core/board','desk-data workspace workspace-api locate remote'),'desktop/logo.png','desktop/logo.ico','desktop/logo.icns','desktop/main.mjs','desktop/ssh.mjs','desktop/connection.mjs','desktop/preload.cjs','desktop/launcher.html','desktop/launcher.css','desktop/launcher.js','desktop/package.json','desktop/build.mjs',
      'THEMES.md','benchmark/evaluate.mjs','benchmark/engine.mjs','benchmark/profiles.mjs','benchmark/agent-trial.mjs','benchmark/sp-corpus.mjs','benchmark/fresh.json','benchmark/compare.mjs','benchmark/blind.json','benchmark/known.json','server/search/install.py','server/search/vectors.py','server/search/retrieval.mjs','server/search/adaptive.mjs','server/search/layers.mjs','server/search/evidence.mjs',
      'server/core/kernel.mjs','server/web.mjs','server/ssh.mjs','server/tunnel.mjs','workspace.mjs','skills/mindmap-workspace/SKILL.md',
      ...src('mod/delivery','map-reviews desk-dialogs workspace-panel'),
      ...src('app','reader'),
      ...src('shared/ui','navigation'),'src/core/board/maps.json','src/mod/delivery/map-findings.json','src/mod/delivery/reader.css',
      'PLAN.md','README.zh-CN.md','SECURITY.md','CONTRIBUTING.md','benchmark/README.md','desktop/README.md','CHANGELOG.md','LICENSE','NOTICE','wrangler.jsonc','README.md','package-lock.json','.gitignore',
      'examples/agent-system.md','examples/mindmap-v2.md','examples/mindmap-v2-view.md',
      'git.html','git-reader.ts','git-review.ts','git-client.ts','issue-agent.mjs',
      'plan.html','standalone.mjs','vite.config.mjs','verify.mjs','architecture.mjs','package.json','tsconfig.json'],
    tests:tests('environment git-client git-review issue-agent library map-reviews project workspace server ssh retrieval standalone'), design:purpose+'2'
  },
  {
    id:'windows', label:'多窗口对照（本机 bk）', goal:'本机开启分窗后，怎样跟随同一节点并保留各自的视野？',
    checks:[
      ['follow','跟随选中节点，保留本窗栏目','src/mod/windows/desk-sync.ts','windowState'],
      ['pin','固定位置或独立查阅','src/mod/windows/window-layout.ts','receives'],
      ['restore','恢复窗口组合，拦截时在本页切换','src/mod/windows/desk-windows.ts','windowOptions']
    ],
    gap:'窗口尺寸和屏幕位置由浏览器最终决定。跨设备同步尚未接入。',
    files:[
      ...src('mod/windows','desk-sync desk-windows window-layout'),
      ...src('mod/reading','desk-map'),'src/mod/windows/windows-review.json','examples/windows-audit.md'], tests:tests('project desk'),
    design:purpose+'1/2', review:'src/mod/windows/windows-review.json'
  },
  {
    id:'audit', label:'Agent 审计（本机 bk）', goal:'通过本机工具或命令行交接任务，怎样核对 Agent 引用的原文？',
    checks:[
      ['scope','按当前节点准备问题与清单','src/mod/audit/desk-task.ts','setup'],
      ['extract','按段落索引取证','src/core/audit/audit.ts','sections'],
      ['quote','回交时核对任务、清单和引文','src/core/audit/audit-report.ts','validate']
    ],
    gap:'引文一致只说明有这段原文。结论和实际运行结果仍需逐条复核。',
    files:[
      'AGENT-GUIDE.md','examples/agent-audit.md',
      ...src('mod/audit','desk-audit desk-task audit-files audit-example'),
      ...src('core/audit','audit audit-report'),
      ...src('core/board','map-outline'),
      'agent.mjs','agent-bridge.mjs','src/mod/audit/audit.css'],
    tests:tests('audit map-reviews'), design:purpose+'2/0'
  }
]
// The same core file can implement a shared contract and serve multiple features.
const shared = (...dirs:string[]) => [...new Set(modules.flatMap(m=>m.files))].filter(f=>dirs.some(d=>f.startsWith(d)))
export const architecture:Module[] = [
  {
    id:'shell', label:'工作台装配', dir:'src/app/', goal:'页面入口如何把文件树、脑图和侧栏接到同一次选择上？',
    checks:[
      ['compose','双目录、脑图和底部关联同步定位','src/app/desk.ts','start'],
      ['sidebar','右栏只留确认和记录','src/app/desk.ts','start'],
      ['bk','分窗、工程、AI 审计和讨论仅本机 bk 开启','src/app/bk/tools.ts','mountTools'],
      ['dialog','统一弹窗与交互入口','src/shared/ui/dialog.ts','open']
    ],
    files:shared('src/app/','src/shared/'), tests:tests('desk library'), design:view+'0',
    gap:'浏览器窗口和弹窗行为需要在目标设备上实测。'
  },
  {
    id:'board', label:'脑图与版本', dir:'src/core/board/', goal:'如何共享节点身份，并让改图、撤销和多窗保存遵循同一版本？',
    checks:[
      ['ancestry','沿父节点还原完整路径','src/core/board/desk-data.ts','pathOf'],
      ['merge','合并主流程和选中的额外处理','src/core/board/preconfirm.ts','mergePlan'],
      ['dependent','拒绝主流程时列出依赖它的例外','src/core/board/preconfirm.ts','rejectionScope'],
      ['snapshot','归档和拒绝时保存分支快照','src/core/board/desk-data.ts','branchOf'],
      ['upgrade','更新内置图，保留本机改字和记录','src/core/board/desk-data.ts','upgradeProject'],
      ['revision','按基准版本写入，拦截过期草稿','src/core/board/desk-store.ts','apply']
    ],
    files:shared('src/core/board/'), tests:tests('desk preconfirm'), design:purpose+'2/1',
    gap:'同一工程服务共享版本。浏览器副本单独保存。'
  },
  {
    id:'mapping', label:'工程与节点映射', dir:'src/core/project/', goal:'如何从一个设计节点找到实现，并从共享文件反查所有使用方？',
    checks:[
      ['bindings','关联节点、文件和函数','src/core/project/v2-project.ts','relationsFor'],
      ['inherit','新增例外沿用上级的实现位置','src/core/project/v2-project.ts','projectScope'],
      ['origin','按原图路径关联设计依据','src/core/project/v2-project.ts','connections']
    ],
    files:shared('src/core/project/'), tests:tests('project library'), design:purpose+'1/0',
    gap:'关联由工程登记，未登记的运行时调用不在范围内。'
  },
  {
    id:'protocol', label:'Agent 任务与证据协议', dir:'src/core/audit/', goal:'Agent 收到什么材料，交回的证据怎样核实？',
    checks:[
      ['task','绑定任务范围与资料版本','src/core/audit/audit.ts','createTask'],
      ['citation','按任务核对报告引文','src/core/audit/audit-report.ts','validate']
    ],
    files:shared('src/core/audit/'), tests:tests('audit'), design:purpose+'2/0',
    gap:'校验引用不能代替人工判断结论。'
  },
  {
    id:'service', label:'工程内核与持久化', dir:'server/core/', goal:'代码所在主机怎样维护一份可供人和 Agent 共用的工程？',
    checks:[
      ['open-project','从工程目录载入总图、子图和代码关联','server/core/kernel.mjs','openProject'],
      ['save-project','核对版本，原子保存脑图和决定记录','server/core/kernel.mjs','commitProject'],
      ['path-index','按问题检索分层路径，再取节点和关联依据','src/core/board/locate.ts','locate'],
      ['semantic','向量查相似问法，混合检索保留文件与函数命中','server/search/retrieval.mjs','retrieve'],
      ['read-project','CLI 和 MCP 读取同一版本，AI 提案交人确认','server/core/kernel.mjs','loadWorkspace']
    ],
    files:['server/core/kernel.mjs','workspace.mjs','src/core/board/locate.ts','server/search/retrieval.mjs','server/search/vectors.py'], tests:tests('server workspace retrieval'), design:purpose+'2/1',
    gap:'工程包用于交换内容，完整记录需要随工程状态一起备份。'
  },
  {
    id:'access', label:'Web、SSH 与桌面接入', dir:'server/', goal:'同一工作台如何连接本机或远程工程？',
    checks:[
      ['web-host','工程主机仅在本机提供工作台和授权接口','server/web.mjs','createWorkbench'],
      ['web-client','Web 显示工程来源，断线保留草稿','src/core/board/remote.ts','request'],
      ['ssh-forward','SSH 转发到远程工程，代码留在原机','server/tunnel.mjs','forwardArgs'],
      ['desktop-plan','桌面默认使用 SSH，本机直连须显式开启','desktop/connection.mjs','connect']
    ],
    files:['server/web.mjs','server/ssh.mjs','server/tunnel.mjs','src/core/board/remote.ts','desktop/connection.mjs','desktop/ssh.mjs','desktop/main.mjs'], tests:tests('server ssh'), design:purpose+'2',
    gap:'桌面端复用工程工作台，预览包尚未签名和公证。'
  }
]
export const scopes = [...architecture,...modules]
export const directoryOf = (m:Module)=>m.dir ?? 'src/mod/'+m.id+'/'
export function directoryTarget(dir:string) {
  if (dir==='src/mod/') return 'business'
  if (dir==='src/core/') return 'architecture'
  if (dir==='src/shared/' || dir==='src/shared/ui/') return 'shell'
  return scopes.find(m=>directoryOf(m)===dir)?.id
}
export function projectScope(path:{id:string}[]) {
  const group = scopes.find(m=>path.some(n=>n.id===m.id))
  const check = group?.checks.find(c=>path.some(n=>n.id===c[0]))
  return {group,check}
}
const ties = [
  ['shell','reading','工作台把选中节点交给画布，画布按可用空间排布。'],
  ['shell','windows','本机 bk 的分窗只同步选中节点，保留各自面板。'],
  ['board','decisions','预确认在副本上合并，正式确认时核对基准版本。'],
  ['board','delivery','导入保留原图节点身份，工作副本单独保存。'],
  ['mapping','engineering','从规则定位函数，点共享文件可反查多个使用方。'],
  ['service','delivery','工程目录与外部工具共享一份脑图。'],
  ['access','decisions','Web 和 SSH 共用同一套预确认与版本检查。'],
  ['protocol','audit','任务限定选读范围，回交时核对原文和清单。']
] as const
export const projectRelations = ties.map(([from,to,why])=>({from,to,why}))
export function projectDirectory(id:string) {
  return id==='architecture' ? 'src/core/' : id==='business' ? 'src/mod/' : ''
}
export function peers(id:string) {
  return ties.filter(([a,b])=>id===a || id===b).map(([a,b,why])=>({id:id===a?b:a,why}))
}
// Keep the current requirement for shared implementations when it matches.
// Files without a registered function take the reader to their owning module.
export function fileTarget(path:string, current?:string) {
  const links = relationsFor(undefined,path)
  const match = links.find(b=>b.id===current) ?? links.find(({module:m})=>m.id===current || m.checks.some(c=>c[0]===current))
  return (match ?? links[0])?.id
}
// A file may serve several modules. Never infer a function link from ownership alone.
export function relationsFor(moduleId?:string, file?:string) {
  const owners = file || moduleId==='root' ? scopes : !moduleId || moduleId==='business' ? modules :
    moduleId==='architecture' ? architecture : scopes.filter(m=>m.id===moduleId)
  return owners.flatMap<{module:Module,id:string,file:string,check?:Check}>(m=>{
    if (file && !m.files.includes(file) && !m.tests.includes(file)) return []
    const checks = m.checks.filter(c=>!file || c[2]===file)
    if (checks.length) return checks.map(c=>({module:m,id:c[0],file:c[2],check:c}))
    return file ? [{module:m,id:m.id,file}] : []
  })
}
export const descriptions:Record<string,string> = {
  openProject:'按工程目录读取初始图和已保存的状态，核对代码关联与跨图入口。',
  commitProject:'检查基准版本和请求编号，保存整份状态。冲突时保留当前版本。',
  locate:'优先核对精确名称和符号，按路径、备注和代码的词项匹配返回少量候选。命中后再读原文。',
  loadWorkspace:'在每次 CLI、MCP 或只读接口调用时加载工程的当前版本。',
  createWorkbench:'用连接码打开一个工程，工作台与接口共用一个本机端口。',
  request:'公网工作台仅在浏览器本地保存。桌面 SSH 会话只打开所选工程，重连后核对版本。',
  forwardArgs:'通过系统 SSH 转发本机端口，复用已有主机别名。',
  tunnel:'桌面端通过系统 SSH 的标准流访问选定目录，转发仅供手工使用。',
  start:'两列目录和脑图共用当前选择。右侧确认处理改图，记录按决定类型回查。',
  mountTools:'本机以 npm run dev:bk 启动后才会装配分窗、工程、AI 审计和讨论入口。',
  branchOf:'记录当时的上级路径、节点、所有下级和备注。日后改名不影响快照。',
  upgradeProject:'按节点编号补充内置内容，跳过已归档分支，保留个人修改和版本记录。',
  rejectionScope:'拒绝主流程会一并拒绝依赖它的未处理例外，独立例外仍可单独决定。',
  projectScope:'从例外沿上级路径查找对应规则。继承的位置只能作为复查线索。',
  sourceTree:'左栏按构建时的真实路径展示文件，可以用函数名查找它所在的文件。',
  studio:'在第二列选业务节点，中央脑图聚焦，左侧定位到已登记的实现，底部列出关联。',
  fileTarget:'选中文件后，底部列出各条关联。点最右列回到对应脑图节点。',
  editing:'改文字、加子节点和补例外都先看图。只补背景时，点「记备注」直接保存。',
  sourceHints:'● 关联表示已有实现映射，◇ 可能提示需要复查的文件或目录。预确认不会改源码。',
  compare:'左右保留同一上级和同级。左图红框划掉将替换或移走的内容，右图绿色标出新增和改写。',
  rejectSelection:'核对拒绝范围，可填理由。确认拒绝后原图不变，在「记录 → 已拒绝」查当时的方案。',
  park:'归档移走当前分支和全部下级，保留上级路径及备注。实际工程文件保持原样。',
  restore:'在「记录 → 已归档」预览恢复。上级也被归档时，先恢复上级。',
  history:'按改图、已拒绝、已归档等分类查节点、路径或理由。撤销会新增一条记录。',
  share:'Markdown 和完整 JSON 都带历史记录，分享前核对其中的备注和分支内容。',
  open:'各模块通过共用弹窗显示自己的内容。',
  pathOf:'从节点沿父级回到根，生成目录和审计共用的路径。',
  remaining:'一批只写入勾选的内容。右下「待确认」可以接着处理余项，已拒绝的项不会再列出。',
  mergePlan:'只合并已选择的步骤和例外，保留其他处理待后续决定。',
  relationsFor:'文件可以对应多条规则，只有登记过的函数才显示行号。',
  rollup:'沿子图逐级汇总进展，共用的图只计一次，引用不计入。',
  pack:'将当前工程的图、关联、代码绑定和版本摘要打包。',
  invoke:'按节点读取资料，核对版本与原文后生成提案或审计意见。',
  connections:'根据原图节点路径匹配最具体的设计依据。',
  createTask:'把检查清单、资料和版本绑定到同一任务。',
  focusLayout:'点「工作台装配」，看顶部路径是否对齐、右侧是否先展示四条规则。宽屏下看左下方的业务模块，缩小窗口后检查当前规则能否找到。',
  questionMap:'点问题中的引文，定位到原图对应节点。',
  arrangeColumns:'缩小窗口后重新排布，保留当前焦点。',
  windowState:'主窗选中一个节点，工程窗和讨论窗同步定位，各自保留栏目和缩放。',
  receives:'固定窗只发出选择。独立窗单独浏览，既不发送也不接收选择。',
  windowOptions:'按节点保存窗口组合，恢复时优先复用已打开的窗口。',
  validateIndex:'核对源码目录与需求归属，检查跨模块引用、依赖方向和循环引用。',
  impact:'改动一个文件后，列出需要复查的模块和测试。',
  explore:'从同一条规则查看两个样本版本的保存逻辑。',
  setup:'只交给 Agent 当前问题、检查清单和选中的资料。',
  sections:'先看目录，再按需读取与问题有关的段落。',
  validate:'报告交回时逐条核对任务、清单和引用原文。',
  apply:'两窗同时改稿时，保存旧稿要先提示冲突，保留两份内容。',
  commit:'事务完成后读取新版本，核对保存结果。',
  scopePanel:'串行步骤整段选择，额外处理可单选。依赖某一步的例外需要和主流程一起采纳，或等主流程生效。',
  snapshot:'导入副本保留原文和受保护范围。',
  loadReview:'按导入时的原图核对报告中的引文。',
  buildIndex:'构建时从当前文件重新生成工程索引。'
}
// Do not describe a personal rewrite as if it were the built-in rule.
export function ruleGuide(id:string,label:string) {
  for (const m of scopes) {
    const rule = m.checks.find(c=>c[0]===id && c[1]===label)
    if (rule) return descriptions[rule[3]]
  }
}
export function projectItems() {
  const branch = (id:string,label:string,list:Module[])=>[
    {id,parent:'root',label}, ...list.flatMap(m=>[
      {id:m.id,parent:id,label:m.label},
      ...m.checks.map(([id,label])=>({id,parent:m.id,label}))
    ])
  ]
  return [{id:'root',label:mapTitles.v2},...branch('architecture','总体架构',architecture),...branch('business','业务模块',modules)]
}
export const purposeMap = 'system/mindmap-v2'
export const viewMap = 'system/mindmap-v2-view'
export const mapTitles = {
  'v2-guide':'脑图工具 V2',
  [purposeMap]:'产品定位与设计原则',
  [viewMap]:'脑图布局与交互',
  v2:'总体架构与业务模块'
}
export const hasBuiltinIndex = (board:{id:string}) => board.id==='v2'
export const linkedMaps = ['v2',purposeMap,viewMap]
type Destination = {board:string,selected:string}

// Each row binds an iteration item to source paths. Keep the imported IDs even
// when presentation-only ancestors are omitted. More specific paths win.
const relations:Record<string,string[]> = {
  root:[purposeMap+'&node=0',viewMap+'&node=0'],
  architecture:[purpose+'1'], business:[purpose+'2'],
  ...Object.fromEntries(architecture.flatMap(m=>[m.id,...m.checks.map(c=>c[0])].map(id=>[id,[m.design]]))),
  ...Object.fromEntries(modules.map(m=>[m.id,[m.design]])),
  reading:[view+'0',purpose+'0'],
  focus:[view+'0/0'], questions:[view+'0/1'], width:[view+'1',view+'2'],
  windows:[purpose+'1/2',view+'1/0/3'],
  follow:[purpose+'1/2/1/0',view+'1/0/3/1'],
  pin:[purpose+'1/2/1/1',purpose+'1/2/1/2',view+'1/1/1'],
  restore:[purpose+'1/2/2',view+'1/1/2'],
  files:[purpose+'1/0/1'], locate:[purpose+'1/0/0'], reverse:[purpose+'1/0/2'],
  edit:['system/mindmap-v2&node=0/1/1/0/0'], hints:[purpose+'1/1/1'], compare:['system/mindmap-v2&node=0/1/2/2/0'],
  accept:[purpose+'1/3/1'], reject:[purpose+'2/0/1'], archive:[purpose+'2/0/2'], recover:[purpose+'2/0/2'],
  records:[purpose+'2/0/2'], export:[purpose+'2/0'],
  layers:[purpose+'1/1/0'], impact:[purpose+'1/0/2/0'], trace:[purpose+'1/1/1'],
  scope:[purpose+'0/0/0'], extract:[purpose+'1/1/1'], quote:[purpose+'2/0/0'],
  conflicts:[purpose+'2/1/1'], commit:[purpose+'2/1/2'], review:[purpose+'1/3'],
  workspace:[purpose+'0/0/1'], 'workspace-files':[purpose+'1/0/2'], 'workspace-api':[purpose+'2/0'],
  import:[purpose+'1/1/0'], original:[purpose+'1/1/2'], release:[purpose+'2/0/0']
}
export function connections(board:string,selected:string):Destination[] {
  if (!linkedMaps.includes(board)) return []
  const from = board+'&node='+selected
  const matches = Object.entries(relations).flatMap(([id,paths])=>paths
    .filter(p=>from===p || from.startsWith(p+'/')).map(p=>({id,length:p.length})))
  const longest = Math.max(...matches.map(m=>m.length))
  const ids = board==='v2' ? [selected] : matches.filter(m=>m.length===longest).map(m=>m.id)
  const links = new Set<string>()
  for (const id of ids) {
    if (!Object.hasOwn(relations,id)) continue
    if (board!=='v2') links.add('v2&node='+id)
    for (const target of relations[id]!) if (!target.startsWith(board+'&node=')) links.add(target)
  }
  return [...links].map(link=>{
    const [board,selected] = link.split('&node=')
    return {board:board!,selected:selected!}
  })
}

export function impact(files:SourceFile[], path:string) {
  const affected = new Set([path])
  for (const p of affected)
    for (const f of files) if (f.imports.includes(p)) affected.add(f.path)
  const direct = scopes.filter(m=>m.files.includes(path) || m.tests.includes(path))
  const related = scopes.filter(m=>!direct.includes(m) && m.files.some(p=>affected.has(p)))
  return { direct, related, callers:files.filter(f=>f.imports.includes(path)).map(f=>f.path),
    tests:[...new Set([...direct,...related].flatMap(m=>m.tests).concat([...affected].filter(p=>p.startsWith('test/'))))] }
}
export function anchor(files:SourceFile[], [, ,path,name]:Check) {
  const file = files.find(f=>f.path===path)
  const fn = file?.symbols.find(s=>s.name===name)
  if (!file || !fn) throw Error('检查项缺少实现入口 ' + path + '#' + name)
  return path + ' · ' + name + ' L' + fn.start + '–' + fn.end
}
export function dependencies(files:SourceFile[], m:Module, c:Check) {
  const paths = new Set([c[2]])
  for (const path of paths) {
    const file = files.find(f=>f.path===path)
    for (const p of file?.imports ?? []) paths.add(p)
  }
  m.tests.forEach(p=>paths.add(p))
  return Object.fromEntries(files.filter(f=>paths.has(f.path)).map(f=>[f.path,f.digest]))
}
export function changed(v:Verification, label:string, current:Record<string,string>) {
  const paths = new Set([...Object.keys(v.sources),...Object.keys(current)])
  return [...(v.label===label?[]:['规则文字']), ...[...paths].filter(p=>current[p]!==v.sources[p])]
}
export function auditScope(files:SourceFile[], m:Module, node:string) {
  const check = m.checks.find(c=>c[0]===node)
  const checks = check ? [check] : m.checks
  const paths = new Set([...checks.map(c=>c[2]), ...m.tests])
  return { goal:m.goal, criteria:checks.map(c=>c[1]), doc:{ name:'V2 · '+m.label+' · 工程索引.md',
    text:['# '+m.goal,...checks.map(c=>c[1]+' → '+anchor(files,c)),
      '# 取证范围','以下为构建时的定位信息。请核对源码和实测记录，缺少证据时标为未知。',
      ...files.filter(f=>paths.has(f.path)).map(f=>f.path+' · SHA-256 '+f.digest),
      'node --test '+m.tests.join(' '),m.gap].join('\n') } }
}
