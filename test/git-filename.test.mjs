import {test} from 'node:test'
import assert from 'node:assert/strict'
import {filenameNote} from '../git-filename.ts'

function check(notes) {
  for (const [path,expected] of Object.entries(notes)) assert.equal(filenameNote(path),expected,path)
}

test('同名源码仅在对应目录使用专用说明',()=>{
  check({
    'src/mod/reading/canvas/focus.ts':'动态焦点布局',
    'x/y/src/mod/reading/canvas/focus.ts':'动态焦点布局',
    'x/src/y/src/core/board/workspace-api.ts':'脑图工程接口',
    'x/y/othersrc/mod/reading/canvas/focus.ts':'焦点',
    'src/mod/reading/canvas/geometry.ts':'画布布局计算',
    'src/mod/reading/canvas/picker.ts':'节点搜索与选择',
    'src/focus.ts':'焦点',
    'git-pages.ts':'工程分图加载',
    'git-file-index.ts':'工程文件索引',
    'git-file-focus.ts':'节点与文件联动',
    'src/mod/engineering/logic-tree.ts':'逻辑树',
    'test/git-pages.test.mjs':'工程分图加载测试',
    'src/core/board/workspace-api.ts':'脑图工程接口',
    'server/ssh.mjs':'SSH 服务端',
    'desktop/ssh.mjs':'SSH 客户端'
  })
})

test('识别项目说明、依赖、点文件、配置和工作流',()=>{
  check({
    'README.md':'项目说明',
    'docs/readme.MD':'项目说明',
    'README.zh-CN.md':'项目说明（简体中文）',
    '.gitignore':'Git 忽略规则',
    '.env.example':'环境变量示例',
    'package-lock.json':'npm 依赖锁文件',
    'vite.config.mjs':'Vite 配置',
    '.github/workflows/check.yml':'检查工作流',
    'docs/guide.md':'指南文档'
  })
})

test('按词翻译大小写与分隔符，并识别多重后缀',()=>{
  check({
    'test/login.test.ts':'登录测试',
    'tests/login.spec.tsx':'登录测试',
    'test/test_login.py':'登录测试',
    'auth/login_test.go':'登录测试',
    'src/UserCard.vue':'用户卡片组件',
    'src/login-form.module.css':'登录表单模块样式',
    'src/types/user.d.ts':'用户类型声明',
    'server/user_service.py':'用户服务',
    'server/APIClient.ts':'接口客户端',
    'scripts/deploy.mjs':'部署脚本',
    'contracts/Token.sol':'代币合约',
    'contracts/interfaces/IERC20.sol':'IERC20 接口',
    'assets/logo.svg':'标志图片'
  })
})

test('未知名称保留原词与文件类型，不从父目录猜测功能',()=>{
  check({
    'login/QuxFrob_V3.ts':'QuxFrob_V3 源码',
    'test/QuxFrob.test.ts':'QuxFrob 测试',
    'service/QuxController.ts':'Qux 控制器',
    'assets/Obsidian.woff2':'Obsidian 字体',
    'docs/接入说明.md':'接入说明文档',
    'misc/foo.xyz':'foo.xyz 文件',
    'misc/constructor.ts':'constructor 源码',
    'misc/__proto__.ts':'__proto__ 源码'
  })
})
