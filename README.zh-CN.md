# Stapleport Mindmap

[English](README.md) · [官网](https://mindmap.stapleport.com/) · [直接打开工作台](https://mindmap.stapleport.com/desk.html) · [桌面客户端](desktop/README.md) · [下载 v2.5.1](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.5.1) · [Agent 接入指南](AGENT-GUIDE.md)

**从脑图上的一个问题，追到对应的代码和测试。有人提出修改时，并排看过原文和改文，再决定是否采纳。**

[![Stapleport Mindmap 示例工程的文件目录、脑图和审阅工具](site/workbench.png)](https://mindmap.stapleport.com/desk.html)

## 先在浏览器里试试

首次打开[工作台](https://mindmap.stapleport.com/desk.html)，画布上只有一个根节点。浏览器本地模式把改动保存在当前浏览器，不连接工程服务器。界面使用简体中文，无需注册或接入 AI。

1. 选中根节点，点「＋ 子节点」。用「关联图与文件」挂接子图、引用其他节点，或记录文件路径、函数和测试。
2. 按 `/` 搜索，方向键移动，`P` 固定节点，`F` 将当前节点移到画布中央。点「工具」审阅建议、查看记录。

点顶部「示例工程」可查看 9 张内置脑图。以前对示例的修改也保留在这里。

两个窗口同时打开一份草稿。第一个窗口已经保存，第二个窗口还能保存旧稿吗？打开[保存冲突演练](https://mindmap.stapleport.com/desk.html?board=small)，切到「双窗冲突」，点下方结论就能找到改变答案的例外。还可以[对照两版示例代码](https://mindmap.stapleport.com/trace.html)。

- 打开虚构的[星湾书展领书指南](https://mindmap.stapleport.com/desk.html?board=system/agent-system&view=questions)，对照两种领书流程，从回答回到原文找依据。
- 看看[这款工具自身的架构](https://mindmap.stapleport.com/desk.html?board=v2&node=root&view=studio)。选一条需求找实现，或从一个文件反查哪些规则依赖它。

**清理站点数据前，请先导出需要保留的内容。** 普通工作台将改动保存在当前浏览器，只通过 JSON 工程包导入和导出工程。需要直接读写项目目录时，请用桌面 SSH 或显式启动的本机服务。点「工程工作区 → 导出工程包」下载 JSON。重新打开工程包会创建独立副本。包内有当前脑图、备注、关联、文件路径和近期变动摘要。完整历史、待审提案和归档快照仍保留在原工作区。

## 在 GitHub 私库工程里提出修改

1. 把检查过的工程包命名为 `project.workspace.json`，放在独立私库的 `main` 分支根目录，启用 Issues。只需这份工程包就能开始。现有工作台的副本不会自动同步。
2. 打开 [GitHub 工作台](https://mindmap.stapleport.com/git.html)，点「使用 GitHub 登录」。首次使用点「安装或调整授权」[安装应用](https://github.com/apps/stapleport-mindmap/installations/new)。选「Only select repositories」，只勾选自己的脑图专用私库。应用请求 Contents 只读、Issues 读写、Metadata 只读。组织仓库可能需要管理员批准。回到页面点「刷新仓库」，选择仓库后点「打开工程」。
3. 直接在图上改文字、新增节点、写备注和例外、关联图或文件、归档节点。例外会显示为以「例外 · 」开头的子节点。可以撤销，也可以切到其他图继续改。
4. 点「暂存」查看多张图的改动清单。核对后可补充批次说明，合发一个 Issue，也可以放弃整批改动。仍可针对单个节点留言。已锁定或有待审提案的节点只能讨论。
5. 另行授权并启动你的 [Agent](AGENT-GUIDE.md#private-github-projects)。提案发布后，在工作台对照整批改动，通过 Issue 评论采纳、驳回或讨论。命令行工具不会自动推送或合并。改动按授权合入后，重新打开工程查看结果。

**按文件或业务定位。** 「工程目录」只列出已关联的文件和测试，保留相对路径的每一级目录。可按中文备注、原名或路径搜索。点「架构与业务」里的节点，「工程目录」会自动展开路径，滚动到第一个关联文件并高亮所有匹配项。用 ↑ ↓ 逐个查看，点文件回到对应节点。优先显示直接关联的文件和测试。没有直接关联时，先看最近的下级，再看最近的上级。左栏会标出关联来源。

「架构与业务」会自动预览下一级，包含子图入口。点 ＋ 展开一层，点 − 收起最深一层。点顶部图名切换脑图。没有文件关联时，左栏显示工程图集。

**按需打开脑图。** 工程较大时，可以在同一私库中[生成分图索引](AGENT-GUIDE.md#private-github-projects)。工作台会自动识别与 `main` 上工程包匹配的索引，先加载目录和首页，打开其他图或定位子图中的文件时再读取相应内容。同一提交下切回已打开的图时，工作台会复用内存中的内容。没有索引的仓库仍按原方式加载完整工程包。选中子图入口可以预览下一层，点箭头进入原图。打开工程图集，选择「搜索全部节点」可跨图定位。导出、全局搜索、查看全部关联或核对批量提交时，工作台会读取原始的 `project.workspace.json`。

**发送前检查。** 归档会从提案中的工程包移除整条分支。如果想保留，请在发送前撤销。每批最多 200 项改动，整个 Issue 的 JSON 正文最多 60,000 个字符。

**重新打开工程。** 在[启用持久登录](SECURITY.md#github-sign-in)的 HTTPS 站点，GitHub App 登录后会用加密的 HttpOnly Cookie 保存会话。再次用同一浏览器访问时，工作台会重新查询已授权仓库，核对仓库数字 ID 后自动打开上次的工程。点「切换仓库 → 选择其他仓库」可以保持登录并换库。Worker 会按需为短期访问令牌续期。会话从登录或令牌续期起最长保留 30 天，单纯刷新页面不会延长有效期。

**恢复暂存。** 即使关闭整个浏览器，也可以用原来的浏览器配置回到同一站点，以同一 GitHub 账号打开同一仓库。提交未变时，工作台会从 `localStorage` 恢复暂存的改动和批次说明。若 `main` 已更新，旧批次只能导出或放弃。切换仓库、断开或退出登录都会保留已保存的批次。发送成功、点「放弃全部」或撤销最后一项改动时，工作台会清除该批次。

**保留副本。** 未发送的单节点留言只留在内存中。无法核实 GitHub 用户 ID 或本地存储受限时，新改动也可能只留在内存中。离开页面前请复制留言，点「暂存 → 导出修改」备份整批改动。工作台的「导出」只下载 `main` 上的工程包。清理站点数据或结束隐私浏览可能丢失草稿。

**升级或同时打开多个窗口。** 如果旧版标签页还开着，直接在该页刷新，用同一账号打开同一仓库，即可迁移旧批次。若提示另一个窗口已修改暂存，请先导出当前标签页中要保留的改动，再刷新。

**共用浏览器时请注意隐私。** 他人可能看到暂存中的私有文字和文件路径。请逐库导出并放弃暂存，再点「断开」或「退出」清除当前浏览器的工作台登录。只关闭标签页可能仍保持登录。要撤销应用授权，请到 [GitHub 设置](https://github.com/settings/applications)操作。

**访问权限。** 浏览器直连 GitHub 读取工程文件、提交 Issue 和评论。下载的脑图只留在内存中。工作台不写仓库文件，也不读取电脑目录。纯静态自托管或只需阅读时，可展开「使用细粒度令牌连接」，填写 `owner/repo` 和仅限该库的短期令牌，Contents 只读，Issues 按需授权。手动令牌和未启用持久登录时的 GitHub App 令牌只留在内存中，刷新后需重新连接。

**目录导航。** 图集和原本平铺的子图清单会按图 ID 中的目录自动分组。例如，`guide/setup` 和 `guide/faq` 都归到 `guide` 组。目录分组仅用于导航，在画布上沿用普通分支的瀑布流布局，主线向右，同级节点向下排列。

主题默认跟随系统，可选雾白（浅色）、暮蓝（深色）或经典，也可导入和导出[自定义主题](THEMES.md)。同一浏览器中，同源的 GitHub 工作台和本地工作台共用主题偏好。

## 从源码启动

使用 Node.js 24 和 npm。在终端执行以下命令。

```sh
git clone https://github.com/Stapleport/stapleport_mindmap.git
cd stapleport_mindmap
npm ci
npm run dev
```

打开[本机工作台](http://127.0.0.1:8742/desk.html)。按 Ctrl+C 停止服务。需要静态部署时运行 `npm run build`，通过 HTTPS 提供 `dist/` 里的静态文件。用 `npm run preview` 在同一端口预览构建结果。

如需 GitHub App 登录，请将 `github-login.mjs` 及其依赖打包成[同源 Worker](SECURITY.md#self-hosting-github-sign-in)，把 `GITHUB_CLIENT_SECRET` 存入 Worker Secrets。要在 HTTPS 站点启用持久登录，请另行生成 32 字节随机数据，编码成 64 位十六进制字符串，存入可选的 Worker 密钥 `GITHUB_SESSION_KEY`。两项密钥都不能放进静态资源。

## 在自己的主机上保存工程

### 用桌面客户端打开远端项目

在可信的远端主机上安装 Node.js 24，解压或克隆 [v2.5.1 公开源码](https://github.com/Stapleport/stapleport_mindmap/tree/v2.5.1)。在本机系统 OpenSSH 配置中设好主机别名、用户名、端口和密钥。先在终端核对主机指纹，再用 `ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes work node --version` 确认能免交互登录并找到 Node.js 24。将 `work` 换成自己的别名。标准输出应只有版本号，登录脚本的额外输出会干扰连接。

[桌面客户端](desktop/README.md#connect)默认使用 SSH。按顺序填写以下三项，点「打开工作台」。客户端会通过 SSH 启动远端程序，无需构建网页、启动工作台服务、转发端口或输入连接码。

| 输入项 | 示例 | 要求 |
| --- | --- | --- |
| SSH 主机别名 | `work` | 使用系统配置中的别名，用户名和端口写在 SSH 配置里 |
| 远端工程目录 | `/home/dev/我的项目` | 已有的可读写目录，填写不含符号链接的绝对路径，到项目根目录为止 |
| 远端 Mindmap 源码根目录 | `/opt/stapleport_mindmap` | 目录下应有 `server/ssh.mjs`。绝对路径只用英文字母、数字和 `/ _ - .` |

两条路径末尾都不加斜杠。项目路径不能是文件系统根目录，也不能包含 `.mindmap` 目录。若项目下还没有 `.mindmap/`，连接时会创建它并生成只有根节点的空白图。目录已存在时先校验再复用。校验失败请检查权限和备份，保留原件。如要从浏览器导出的工程包开始，请在**首次连接前**到远端 Mindmap 源码根目录执行 `node workspace.mjs project.workspace.json unpack /home/dev/我的项目/.mindmap`，按实际情况替换路径。

SSH 模式使用文字检索，不加载向量模型。关闭工作台前请确认改动已保存。如果保存时断线，重连后先核对当前版本，再决定是否重新修改。

### 启动本机工程服务

需要用浏览器打开磁盘工程或[手动转发端口](desktop/README.md#manual-tunnel)时，在 Mindmap 源码根目录运行 `npm ci`，再执行下面的命令。服务专用界面输出到 `dist-host/`。公开静态站只发布 `npm run build` 生成的 `dist/`。

```sh
npm run build:host
node workspace.mjs .mindmap init
npm run workbench -- --local .mindmap 8745
```

第二行用于**新建示例工程**。已有工程请跳过这一行。若从导出包开始，把第二行换成 `node workspace.mjs project.workspace.json unpack .mindmap`。两种初始化命令都要求目标目录尚未创建。工程在源码根目录之外时，把启动命令中的 `.mindmap` 换成实际的工程数据目录绝对路径。

打开[工程主机工作台](http://127.0.0.1:8745/)。使用桌面客户端时，启动应用需带 `--allow-local` 参数，才能选择「本机服务」。在主机的另一个交互终端运行 `node server/web.mjs code 8745`，将连接码输入工作台。连接码有写权限，请勿贴进网址、聊天或日志。

如需手动转发，在本机源码根目录运行 `npm run tunnel -- work 8746 8745`，把 `work` 换成自己的 SSH 别名。打开[本机转发地址](http://127.0.0.1:8746/)或选择「本机服务」并填入 `8746`。仍用远端端口 `8745` 在主机上获取连接码。用完按 Ctrl+C 停止转发。

### 备份工程

浏览器副本和主机工程各自独立保存。首次写入后，主机将当前状态保存在 `.mindmap/.live.json`。停写后备份整个工程目录，含隐藏文件及配套的 `workspace.json`、`bindings.json` 和 `maps/`。恢复时整套还原。请勿将 `.mindmap/` 提交到版本库。

## 请 Agent 提出修改

把获准查阅的工程副本和 [工作区 Skill](skills/mindmap-workspace/SKILL.md) 交给 Agent。它可以通过命令行或 MCP 定位节点、查阅上下文，交回供人审阅的文件。用上面创建的示例工程试一次。

```sh
node workspace.mjs .mindmap workspace.list
node workspace.mjs .mindmap map.resolve '{"map":"v2","q":"旧稿冲突时保留两份内容"}'
node workspace.mjs .mindmap node.context '{"map":"v2","node":"conflicts"}'
```

在「工程工作区 → 接收 AI 结果」打开 `*.review.json`。核对原文和版本，预确认看图，再决定是否采纳。采纳提案会更新脑图。修改源码另行操作。

[Agent 指南](AGENT-GUIDE.md)介绍了 MCP、本机检索模型和证据核验。另见[外观主题](THEMES.md)、[检索评测](benchmark/README.md)、[参与贡献](CONTRIBUTING.md)和[安全说明](SECURITY.md)。

## 许可与支持

代码采用 [MIT 许可证](LICENSE)。Stapleport 名称和标志作为品牌资产单独管理，代码许可不授予商标使用权。

如果这个工具对你有帮助，欢迎[请我们喝杯咖啡](https://tools.stapleport.com/coffee/)。打赏完全自愿。二维码只包含下方 EVM 地址。

`0xc03aeE3D9B06fDeA463578ED1a765f42df2F50eA`

[<img src="docs/support-evm.png" width="144" alt="Stapleport 打赏用 EVM 地址二维码">](https://tools.stapleport.com/coffee/)
