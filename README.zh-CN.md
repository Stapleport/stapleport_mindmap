# Stapleport Mindmap

[English](README.md) · [官网](https://mindmap.stapleport.com/) · [直接打开工作台](https://mindmap.stapleport.com/desk.html) · [桌面客户端](desktop/README.md) · [下载 v2.0.1](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.0.1) · [Agent 接入指南](AGENT-GUIDE.md)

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

**清理站点数据前，请先导出需要保留的内容。** 网页版的改动保存在当前浏览器的当前站点。点「工程工作区 → 导出工程包」下载 JSON。重新打开工程包会创建独立副本。包内有当前脑图、备注、关联、文件路径和近期变动摘要。完整历史、待审提案和归档快照仍保留在原工作区。

## 从源码启动

使用 Node.js 24 和 npm。在终端执行以下命令。

```sh
git clone https://github.com/Stapleport/stapleport_mindmap.git
cd stapleport_mindmap
npm ci
npm run dev
```

打开[本机工作台](http://127.0.0.1:8742/desk.html)。按 Ctrl+C 停止服务。需要静态部署时运行 `npm run build`，通过 HTTPS 提供 `dist/` 里的静态文件。用 `npm run preview` 在同一端口预览构建结果。发布时只提供静态产物。

## 在自己的主机上保存工程

想从自己的多台设备打开同一份工程，可以在可信主机上运行工作台。首次使用时，在仓库根目录创建一份新的示例工程。

```sh
npm run build
node workspace.mjs .mindmap init
npm run workbench -- .mindmap 8745
```

打开[工程主机工作台](http://127.0.0.1:8745/)。在主机的另一个交互终端运行 `node server/web.mjs code 8745`，将连接码输入工作台。连接码有写权限，请勿贴进网址、聊天或日志。远程访问可用 [SSH 转发或桌面客户端](desktop/README.md)。[桌面启动器](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.0.0)仍为 v2.0.0。

已有导出的工程包时，用 `node workspace.mjs project.workspace.json unpack .mindmap` 替换初始化命令。两种命令都要求目标目录尚未创建。浏览器副本和主机工程各自独立保存。

首次写入后，主机将当前状态保存在 `.mindmap/.live.json`。停写后备份整个工程目录，含隐藏文件及配套的 `workspace.json`、`bindings.json` 和 `maps/`。恢复时整套还原。请勿将 `.mindmap/` 提交到版本库。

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
