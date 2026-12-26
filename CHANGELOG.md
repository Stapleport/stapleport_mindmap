# Changelog

## 2.5.1

- Select a business node to reveal its linked files and tests. Use ↑ and ↓ to move between matches. Select the same node again to reopen collapsed folders or clear a file search.
- The file tree identifies matches from a child branch or an ancestor when the node has no direct links. It clears stale highlights if no links apply. On small screens, the selected file scrolls into view when you open the file tab.
- In indexed projects, selecting a submap entry loads the relevant map on demand. GitHub permissions and the project format are unchanged.

- 点「架构与业务」中的节点，「工程目录」自动展开并高亮关联文件和测试。用 ↑ ↓ 逐个定位。再次点同一节点，可重新展开目录并清除文件筛选。
- 没有直接绑定时会标明「下级关联」或「沿用上级」。没有匹配项时清除原高亮。手机切回「工程目录」可直接看到当前文件。
- 有分图索引时，点击子图入口按需补读对应分图。GitHub 权限和工程包格式保持不变。

## 2.5.0

- The GitHub workbench automatically uses an [optional map index](AGENT-GUIDE.md#private-github-projects) in the same private repository when it matches the package on `main`. The directory and home map load first. Other maps load when you open them. Revisiting a map at the same commit reuses the copy in memory.
- Navigate bound files and tests by their exact directory paths. Search by original filename or Chinese display label. The business tree previews child nodes and both panes have level controls.
- Dynamic focus now previews the next level on maps whose entries all open submaps. Search across the project from the map library.
- Repositories without an index still open the full package. Full exports and proposal reviews use the original `project.workspace.json`. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

- GitHub 工作台会自动识别同一私库中与 `main` 上工程包匹配的[可选分图索引](AGENT-GUIDE.md#private-github-projects)，先加载目录和首页，打开其他图时再读取内容。同一提交下切回已打开的图时，会复用内存中的内容。
- 工程目录按原路径展示关联文件与测试，可查原名、中文备注或路径。业务树自动预览下一级，两栏均可逐层展开和收起。
- 分图入口全部指向子图时，动态焦点直接预览下一层。需要跨图定位时，在工程图集选择「搜索全部节点」。
- 没有索引的仓库仍会加载完整工程包。导出完整工程或审阅提案时，工作台会读取原始的 `project.workspace.json`。桌面客户端沿用 v2.1.0。

## 2.4.2

- Resume staged GitHub edits and the batch note after restarting your browser. Reopen the same site and repository with the same browser profile and GitHub account. If `main` has moved, you can only export or discard the old batch. Unsent single-node messages stay in memory.
- Switching repositories or signing out keeps [saved batches](SECURITY.md#drafts-and-sign-out) in `localStorage`. On shared devices, export and discard each batch before disconnecting. Sending a batch successfully or undoing its last edit also clears it. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

- 关闭浏览器后，用原来的浏览器配置回到同一站点，以同一 GitHub 账号打开同一仓库，即可恢复暂存的改动和批次说明。若 `main` 已更新，旧批次只能导出或放弃。未发送的单节点留言仍只留在内存中。
- 切换仓库、断开或退出登录都会保留 `localStorage` 中的[暂存批次](SECURITY.md#drafts-and-sign-out)。共用设备时，请先逐库导出并放弃暂存，再断开登录。发送成功或撤销最后一项改动也会清除该批次。桌面客户端沿用 v2.1.0。

## 2.4.1

- On HTTPS sites with [persistent sign-in enabled](SECURITY.md#github-sign-in), the GitHub workbench can reopen your last project after rechecking repository access and the numeric ID. The Worker renews short-lived access tokens as needed. Manual tokens and GitHub App tokens issued without a session key stay in memory.
- **断开** (Disconnect) and **退出** (Sign out) clear this browser’s session. GitHub authorization remains in place. Export unsent edits before leaving. Draft recovery still requires the original tab, account, repository and commit. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

- 在[启用持久登录](SECURITY.md#github-sign-in)的 HTTPS 站点，GitHub 工作台会重新核对仓库授权和数字 ID，自动打开上次的工程。Worker 按需为短期访问令牌续期。手动令牌和未配置会话密钥时的登录令牌仍只留在内存中。
- 点「断开」或「退出」可清除当前浏览器的工作台登录，GitHub 授权仍保留。离开前请导出未发送的改动。暂存仍仅在原标签页、同一账号、同一仓库和同一提交下恢复。桌面客户端沿用 v2.1.0。

## 2.4.0

- Edit GitHub maps directly. Change text, add nodes, notes and exceptions, link maps or files, archive nodes and undo edits. Open **暂存** to check changes across maps and send one Issue or discard the batch. Single-node messages still work.
- The tab keeps unsent edits and the batch note in `sessionStorage`. To recover them, use the same GitHub account, tab, repository and commit. If your user ID is unavailable, edits stay in memory. The full project and token stay in memory. The browser blocks stale requests and never writes repository files.
- The [agent CLI](AGENT-GUIDE.md#private-github-projects) handles `mindmap-batch/1` on a local `agent/issue-N` branch. Compare the published proposal in the workbench and review the whole batch in an Issue comment. The agent needs separate authorization and a manual start. The CLI never pushes or merges.
- Directory groups follow the standard map layout. The main path runs right and siblings stack below. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

- GitHub 工程支持直接改文字、新增节点、写备注和例外、关联图或文件、归档和撤销。点「暂存」核对多张图的改动，一次发一个 Issue，也可放弃整批改动。仍支持单节点留言。
- 当前标签页的 `sessionStorage` 暂存未发送的改动和批次说明。在原标签页登录同一账号，打开同一仓库的同一提交即可恢复。无法获取用户 ID 时，改动只留在内存。完整工程和令牌只留在内存。主分支更新后会拦截过期请求。网页不直接写仓库文件。
- [Agent 工具](AGENT-GUIDE.md#private-github-projects)支持处理 `mindmap-batch/1`，在本地 `agent/issue-N` 分支生成提案。发布后可在网页对照整批改动，通过 Issue 评论审阅。Agent 需单独授权并启动，工具不会自动推送或合并。
- 目录分组沿用普通脑图的瀑布流布局，主线向右，同级节点向下排列。桌面客户端沿用 v2.1.0。

## 2.3.1

- GitHub projects now use the workbench canvas, map navigation, links, search, zoom, pins and full screen. The theme follows your system by default. Both modes share light, dark, classic and custom theme preferences on the same origin.
- The workbench groups maps automatically by directory in the map list and in flat lists of submaps. Groups are for navigation only.
- Edit actions prepare an Issue draft for the selected map and node. Review and send it for your agent to handle. The workbench leaves the package unchanged.
- The repository path index does not read local folders or grant project server access. GitHub permissions are unchanged. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

- GitHub 工程沿用工作台的画布、脑图导航、关联、搜索、缩放、节点固定和全屏功能。主题默认跟随系统，同源页面共用浅色、深色、经典和自定义主题偏好。
- 图集和原本平铺的子图目录会按图 ID 中 `/` 前的目录名自动分组，分组仅用于导航。
- 编辑操作会为所选图和节点填写 Issue 草稿。核对并发送后，Agent 才能接手处理。工作台不直接修改工程包。
- 仓库路径索引不读取电脑目录，也不授予项目服务器访问权限。GitHub 权限不变，桌面客户端仍为 v2.1.0。

## 2.3.0

- Sign in with GitHub and choose a private project from selected-repository installations. The viewer reads the package after you open the project. It can post requests and reviews through Issues.
- A same-origin Worker exchanges an authorization code using PKCE. Repository requests go directly from your browser to GitHub. Static builds retain manual token access.
- Agents use their own GitHub connections. The offline workbench and [desktop clients at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0) are unchanged.

## 2.2.0

- Open a private GitHub project in the separate read-only viewer. Browse maps, search nodes and follow cross-map links. The original workbench keeps its local storage and package exchange.
- Send node requests and review a proposed label through Issues. Reviews include both commit IDs. The viewer checks for changes before posting.
- Use the new issue-agent.mjs CLI to inspect trusted requests, create a local proposal commit and check replies. Publication and integration remain separate authorized operations.
- This release updates the source and static site. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

## 2.1.1

- The public workbench imports and exports projects as JSON packages. It no longer opens, lists or writes local folders. Maps and manually linked paths are preserved. Older folder inventories are left untouched and ignored.
- Public builds now check the generated scripts and static pages for directory access code. Use desktop SSH or an explicitly started loopback service for direct access to project directories.
- This release updates the static site and source. [Desktop clients remain at v2.1.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.1.0).

## 2.1.0

- The desktop client now opens remote projects over system SSH by default. Enter the host alias, project directory and Mindmap source root. The remote helper runs under Node.js 24 without a listening workbench service or a connection code.
- Opening a project creates a blank map in a missing `.mindmap/` directory. Existing workspaces are validated and reused.
- `npm run build` produces the browser-only site in `dist/`. For a local project service, run `npm run build:host` to create `dist-host/`, then `npm run workbench -- --local .mindmap 8745` with an existing workspace. The connection code and manual tunnel commands are unchanged.
- Launch the desktop client with `--allow-local` to access a local or manually forwarded service. See the [desktop guide](desktop/README.md).

## 2.0.1

- The browser workbench opens a blank map with a single root node on first use. Browser mode saves edits locally without connecting to a project server.
- Select **示例工程** (Example project) in the top bar to open the nine built-in maps and revisit earlier edits to them. Existing example links still work.
- Desktop launchers remain at [v2.0.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.0.0).

## 2.0.0

First public release of Stapleport Mindmap.

- Explore related maps from a project overview and follow links between business rules and files.
- Preview edits side by side before accepting, rejecting or archiving a branch.
- Run in the browser or start a local project host. The desktop launcher connects to a running host directly or over SSH.
- Let a coding agent read scoped context, search related evidence and propose changes for human review. Local vector models are optional.
- Start with the included example projects or import a supported tree JSON file. Back up the original before importing. Importing a tree does not transfer server history, permissions, pending reviews or browser storage.
