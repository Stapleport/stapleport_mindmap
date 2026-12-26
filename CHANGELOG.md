# Changelog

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
