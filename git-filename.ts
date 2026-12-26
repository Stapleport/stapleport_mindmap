const byPath = new Map(Object.entries({
  'src/app/desk.ts':'工作台入口','src/app/workbench.ts':'工作台面板控制','src/app/reader.ts':'文档章节导航',
  'src/app/trace.ts':'源码溯源入口','src/core/board/desk-data.ts':'脑图数据模型','src/core/board/desk-store.ts':'脑图存取',
  'src/core/board/locate.ts':'工程节点定位','src/core/board/map-outline.ts':'脑图大纲','src/core/board/maps.json':'示例脑图',
  'src/core/board/workspace.ts':'脑图工程管理','src/core/board/workspace-api.ts':'脑图工程接口',
  'src/core/project/v2-project.ts':'工程模块与关联','src/mod/decisions/comparison.ts':'改动对比',
  'src/mod/decisions/confirmation.ts':'提案确认','src/mod/decisions/records.ts':'操作记录',
  'src/mod/delivery/map-findings.json':'脑图审查结果','src/mod/delivery/map-reviews.ts':'脑图审查记录',
  'src/mod/engineering/studio.ts':'工程文件互查','src/mod/engineering/v2-columns.ts':'工程分栏布局',
  'src/mod/engineering/v2-panel.ts':'工程面板','src/mod/engineering/trace/evidence.ts':'源码版本对照',
  'src/mod/reading/canvas/catalog-layout.ts':'目录布局','src/mod/reading/canvas/context.ts':'上下文节点排布',
  'src/mod/reading/canvas/focus.ts':'动态焦点布局','src/mod/reading/canvas/geometry.ts':'画布布局计算',
  'src/mod/reading/canvas/paint.ts':'画布绘制','src/mod/reading/canvas/picker.ts':'节点搜索与选择',
  'src/mod/reading/desk-map.ts':'工作台脑图','src/mod/reading/tree.ts':'脑图节点树',
  'src/mod/reading/guide/question-map.ts':'问题导图','src/mod/reading/library.ts':'脑图库',
  'src/mod/windows/desk-sync.ts':'多窗口同步','src/mod/windows/desk-windows.ts':'工作台窗口设置',
  'server/web.mjs':'工作台服务','server/search/layers.mjs':'分层检索','server/search/adaptive.mjs':'自适应检索',
  'server/ssh.mjs':'SSH 服务端','server/search/evidence.mjs':'检索依据','server/search/install.py':'本地检索环境安装',
  'desktop/main.mjs':'桌面端入口','desktop/build.mjs':'桌面端构建','desktop/ssh.mjs':'SSH 客户端',
  'desktop/smoke.mjs':'桌面端冒烟测试','git.html':'GitHub 工作台页面','site/git.css':'GitHub 工作台样式',
  'site/landing.css':'首页样式','architecture.mjs':'架构检查','benchmark/profiles.mjs':'检索配置评估',
  'benchmark/agent-trial.mjs':'智能体试验','src/mod/engineering/studio.css':'工程文件互查样式',
  'src/mod/engineering/v2.css':'工程面板样式','.github/FUNDING.yml':'赞助配置'
}))

const byName = new Map(Object.entries({
  'readme.md':'项目说明','readme.zh-cn.md':'项目说明（简体中文）','readme.en.md':'项目说明（英文）','readme':'项目说明',
  'changelog.md':'更新日志','contributing.md':'贡献指南','security.md':'安全说明','agents.md':'智能体指南',
  'agent-guide.md':'智能体指南','skill.md':'技能说明','llms.txt':'大模型阅读指南',
  'license':'许可证','license.md':'许可证','license.txt':'许可证','notice':'版权声明',
  'package.json':'项目包配置','package-lock.json':'npm 依赖锁文件','yarn.lock':'Yarn 依赖锁文件',
  'pnpm-lock.yaml':'pnpm 依赖锁文件','tsconfig.json':'TypeScript 配置','jsconfig.json':'JavaScript 配置',
  'pyproject.toml':'Python 项目配置','requirements.txt':'Python 依赖清单','go.mod':'Go 模块配置',
  'go.sum':'Go 依赖校验值','cargo.toml':'Rust 项目配置','cargo.lock':'Rust 依赖锁文件',
  '.gitignore':'Git 忽略规则','.gitattributes':'Git 文件属性','.gitmodules':'Git 子模块配置',
  '.editorconfig':'编辑器配置','.npmrc':'npm 配置','.nvmrc':'Node.js 版本','.prettierrc':'Prettier 配置',
  '.env':'环境变量','.env.example':'环境变量示例','.env.local':'本地环境变量',
  '.env.development':'开发环境变量','.env.production':'生产环境变量','.env.test':'测试环境变量',
  'dockerfile':'容器构建文件','makefile':'构建规则','index.html':'首页','favicon.ico':'网站图标',
  'main.tsx':'主入口','main.jsx':'主入口','index.tsx':'入口','index.jsx':'入口',
  'robots.txt':'爬虫访问规则','sitemap.xml':'站点地图','_headers':'响应头规则','_redirects':'重定向规则',
  'wrangler.jsonc':'Wrangler 配置','wrangler.toml':'Wrangler 配置','vite-env.d.ts':'Vite 环境类型声明'
}))

const terms = new Map(Object.entries({
  'git-pages':'工程分图加载','git-batch':'批量修改','git-client':'GitHub 客户端','git-directory':'工程目录',
  'git-editor':'脑图节点编辑','git-filename':'文件名备注','git-login':'GitHub 登录','git-navigation':'工程导航',
  'git-reader':'GitHub 工程阅读','git-review':'提案对比与审阅','git-stage':'修改暂存','page-index':'分图索引',
  'issue-agent':'议题处理助手','agent-bridge':'智能体桥接','map-reviews':'脑图审查记录','project-index':'工程索引',
  'git-file-focus':'节点与文件联动','git-file-tree':'工程目录树','git-file-index':'工程文件索引','logic-tree':'逻辑树','file-index':'文件索引','file-tree':'文件树',
  agent:'智能体',api:'接口',app:'应用',application:'应用',architecture:'架构',audit:'审查',auth:'认证',
  base:'基础',batch:'批量',board:'看板',body:'正文',button:'按钮',cache:'缓存',canvas:'画布',card:'卡片',
  client:'客户端',common:'通用',component:'组件',components:'组件',config:'配置',configuration:'配置',
  confirmation:'确认',connection:'连接',constants:'常量',context:'上下文',controller:'控制器',controls:'控件',core:'核心',
  data:'数据',database:'数据库',db:'数据库',default:'默认',desk:'工作台',dialog:'对话框',dialogs:'对话框',
  directory:'目录',editor:'编辑器',editing:'编辑',engine:'引擎',entry:'入口',environment:'环境',
  error:'错误',errors:'错误',evidence:'依据',example:'示例',factory:'工厂',file:'文件',files:'文件',filename:'文件名',
  focus:'焦点',footer:'页脚',form:'表单',global:'全局',globals:'全局',graph:'图形',guide:'指南',
  handler:'处理器',header:'页头',helper:'辅助函数',helpers:'辅助函数',history:'历史记录',home:'首页',
  icon:'图标',icons:'图标',image:'图片',index:'入口',input:'输入框',kernel:'内核',launcher:'启动器',
  layout:'布局',library:'库',list:'列表',loader:'加载器',logger:'日志记录',login:'登录',logout:'退出登录',
  logo:'标志',main:'主入口',manager:'管理器',map:'映射',menu:'菜单',middleware:'中间件',mindmap:'脑图',mock:'模拟',
  model:'模型',models:'模型',module:'模块',navigation:'导航',network:'网络',node:'节点',page:'页面',
  pages:'页面',palette:'调色板',panel:'面板',plan:'计划',plugin:'插件',preconfirm:'预确认',preference:'偏好设置',
  profile:'个人资料',project:'工程',projects:'工程',question:'问题',reader:'阅读器',reading:'阅读',
  records:'记录',register:'注册',registry:'注册表',remote:'远程连接',report:'报告',request:'请求',response:'响应',
  retrieval:'检索',review:'审阅',route:'路由',router:'路由',routes:'路由',rules:'规则',sample:'示例',
  schema:'结构定义',search:'搜索',server:'服务端',service:'服务',services:'服务',session:'会话',
  settings:'设置',sidebar:'侧边栏',source:'源码',standalone:'独立版',state:'状态',storage:'存储',
  store:'存储',style:'样式',styles:'样式',system:'系统',tabs:'标签页',task:'任务',test:'测试',tests:'测试',
  theme:'主题',themes:'主题',token:'令牌',toolbar:'工具栏',tools:'工具',trace:'追踪',tree:'树结构',
  tunnel:'隧道',type:'类型',types:'类型',ui:'界面',user:'用户',users:'用户',util:'工具函数',utils:'工具函数',
  validation:'校验',validator:'校验器',vectors:'向量',version:'版本',view:'视图',wallet:'钱包',web:'网页',
  window:'窗口',windows:'窗口',workbench:'工作台',worker:'Worker',workspace:'工作区',
  account:'账户',accounts:'账户',address:'地址',addresses:'地址',amount:'金额',assets:'资源',balance:'余额',
  bridge:'跨链桥',chain:'链',chains:'链',contract:'合约',contracts:'合约',callback:'回调',callbacks:'回调',
  detail:'详情',details:'详情',display:'显示',download:'下载',events:'事件',email:'邮件',fee:'费用',fees:'费用',
  format:'格式化',guard:'保护',hub:'中心',internal:'内部',intent:'意图',inventory:'库存',invoice:'发票',
  local:'本地',manage:'管理',merchant:'商户',message:'消息',messages:'消息',orders:'订单',order:'订单',
  pay:'付款',payment:'支付',payments:'支付',payout:'付款',price:'价格',prices:'价格',quote:'报价',
  read:'读取',receipt:'回执',refund:'退款',result:'结果',scan:'扫描',send:'发送',sign:'签名',
  signature:'签名',status:'状态',submit:'提交',supply:'供应量',swap:'兑换',transfer:'转账',upload:'上传',
  webhook:'回调通知',webhooks:'回调通知',write:'写入',i18n:'多语言',access:'访问',permission:'权限',
  permissions:'权限',connect:'连接',provider:'提供方',process:'处理',queue:'队列',cron:'定时任务',
  build:'构建',check:'检查',clean:'清理',compare:'对比',create:'创建',deploy:'部署',dev:'开发',
  evaluate:'评估',export:'导出',generate:'生成',import:'导入',init:'初始化',install:'安装',load:'加载',
  migrate:'迁移',preload:'预加载',publish:'发布',release:'发布',run:'运行',save:'保存',setup:'初始化',
  start:'启动',sync:'同步',update:'更新',verify:'验证',git:'Git',github:'GitHub',vite:'Vite',
  eslint:'ESLint',prettier:'Prettier',vitest:'Vitest',webpack:'Webpack',hardhat:'Hardhat',ssh:'SSH'
}))

function translate(stem:string,ext:string) {
  const lookup = (part:string)=>ext==='sol' && /^token$/i.test(part)?'代币':terms.get(part.toLowerCase())
  const exact = lookup(stem)
  if (exact) return exact
  const parts = stem.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').split(/[.\s_-]+/)
  const words = parts.map(lookup)
  if (!words.some(Boolean)) return stem
  return parts.map((part,i)=>words[i] ?? part).join(' ')
    .replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu,'$1').trim()
}

const code = /^([cm]?[jt]sx?|py|go|rs|rb|php|java|kt|cs|cpp|c|h|hpp|swift|sol)$/

function fileType(ext:string,path:string,label:string) {
  if (/^(css|scss|sass|less)$/.test(ext)) return '样式'
  if (/^(html?|vue|svelte|jsx|tsx|astro)$/.test(ext)) return ext.startsWith('htm')?'页面':'组件'
  if (/^(png|jpe?g|gif|webp|svg|avif|bmp)$/.test(ext)) return '图片'
  if (/^(ico|icns)$/.test(ext)) return '图标'
  if (/^(woff2?|ttf|otf)$/.test(ext)) return '字体'
  if (/^(wav|mp3|ogg|flac)$/.test(ext)) return '音频'
  if (/^(mp4|webm|mov)$/.test(ext)) return '视频'
  if (/^(sh|bash|cmd|bat|ps1)$/.test(ext)) return '脚本'
  if (ext==='sol') return /(^|\/)interfaces?\//i.test(path)?'接口':'合约'
  if (ext==='sql') return 'SQL 脚本'
  if (/^(mdx?|rst|txt|pdf|docx?)$/.test(ext)) return '文档'
  if (/^ya?ml$/.test(ext) && path.startsWith('.github/workflows/')) return '工作流'
  if (/^(jsonc?|ya?ml|toml|xml|csv)$/.test(ext)) return /配置|数据$/.test(label)?'':'数据'
  if (code.test(ext)) {
    if (/(^|\/)scripts?\//.test(path)) return '脚本'
    return /\p{Script=Han}/u.test(label)?'':'源码'
  }
  return '文件'
}

export function filenameNote(path:string):string {
  const name = path.slice(path.lastIndexOf('/')+1)
  const lower = name.toLowerCase()
  const source = path.slice(path.lastIndexOf('/src/')+1)
  const known = byPath.get(source) ?? byName.get(lower)
  if (known) return known
  const dot = name.lastIndexOf('.')
  const ext = dot>0 ? name.slice(dot+1).toLowerCase() : ''
  let stem = dot>0 ? name.slice(0,dot) : name
  let kind = ''
  if (/\.d\.[cm]?ts$/.test(lower)) {
    stem = stem.slice(0,-2)
    kind = '类型声明'
  } else if (code.test(ext) && (/[._-](test|spec)$/i.test(stem) || /^test_/i.test(stem))) {
    stem = stem.replace(/[._-](test|spec)$/i,'').replace(/^test_/i,'')
    kind = '测试'
  }
  const label = translate(stem,ext)
  kind ||= fileType(ext,path,label)
  if (kind==='文件' && ext) return name+' 文件'
  if (!kind || label.endsWith(kind)) return label
  return label+(/\p{Script=Han}$/u.test(label)?'':' ')+kind
}
