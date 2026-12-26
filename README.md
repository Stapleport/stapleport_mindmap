# Stapleport Mindmap

[简体中文](README.zh-CN.md) · [Website](https://mindmap.stapleport.com/) · [Open the workbench](https://mindmap.stapleport.com/desk.html) · [Desktop](desktop/README.md) · [Download v2.5.1](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.5.1) · [Agent guide](AGENT-GUIDE.md)

**Follow a question from a mind map to code and tests. Review proposed edits side by side before accepting them.**

[![Stapleport Mindmap example project showing the project structure, mind map and review tools](site/workbench.png)](https://mindmap.stapleport.com/desk.html)

## Try it in your browser

On your first visit, the [workbench](https://mindmap.stapleport.com/desk.html) opens a blank map with a single root node. Browser mode saves edits locally without connecting to a project server. The interface is in Simplified Chinese. No account or AI service is required.

1. Select the root and add a child with **＋ 子节点**. Use **关联图与文件** to link a submap, reference another node, or record a file, function and tests.
2. Press `/` to search, arrow keys to move, `P` to pin a node and `F` to center it. Open **工具** (Tools) for reviews and history.

Choose **示例工程** (Example project) in the top bar to explore nine built-in maps. You’ll also find any edits you previously made to the examples there.

Suppose two windows are editing one draft. The first saves. Can the second still save its older copy? In the [conflict example](https://mindmap.stapleport.com/desk.html?board=small), choose **双窗冲突** and click the verdict to see the rule that changed the answer. Then [inspect the sample source](https://mindmap.stapleport.com/trace.html).

- Open the [book fair guide](https://mindmap.stapleport.com/desk.html?board=system/agent-system&view=questions). Compare two ways to pick up a book at a fictional event. Follow an answer back to its source.
- Explore [Mindmap’s own architecture](https://mindmap.stapleport.com/desk.html?board=v2&node=root&view=studio). Select a requirement to find its implementation, or pick a file to see which rules depend on it.

**Save a copy before clearing site data.** The public workbench saves edits in this browser. It imports and exports projects as JSON packages. Direct directory access requires desktop SSH or the explicitly enabled loopback service. Under **工程工作区**, choose **导出工程包** to download a workspace JSON file. Opening it creates an independent copy. It includes notes, links, file paths and recent change summaries. Full history, pending proposals and archived snapshots stay in the original workspace.

## Propose edits to a private GitHub project

1. Put an inspected export named `project.workspace.json` at the root of `main` in a dedicated private repository with Issues enabled. The package alone is enough to get started. Existing workbench copies remain independent.
2. Open the [GitHub workbench](https://mindmap.stapleport.com/git.html) and select **使用 GitHub 登录**. The first time, follow **安装或调整授权** to [install the app](https://github.com/apps/stapleport-mindmap/installations/new). Choose **Only select repositories** and select just your mind map repository. The app requests Contents read, Issues read and write, and Metadata read. Refresh the list and open the project. Organization owners may need to approve the installation.
3. Edit text, add nodes, write notes or exceptions, link maps or files, or archive nodes directly on the map. An exception appears as a child node starting with “例外 · ”. You can undo edits and switch maps while you work.
4. Select **暂存** (Staged changes). Check the edits across all maps, add an optional note and send one Issue, or discard the batch. You can still send a message about a single node. Locked nodes and nodes with pending proposals are open for discussion only.
5. Authorize and run your [agent](AGENT-GUIDE.md#private-github-projects) separately. Once it publishes a proposal, compare the full batch in the workbench. Accept, reject or discuss it in an Issue comment. The CLI never pushes or merges. Reopen the project after an authorized merge to see the result.

**Navigate by file or topic.** The file tree preserves the folder structure of files and tests linked to map nodes. Search by original path, filename or Chinese label. Select a node in the business tree to expand its folders, scroll to the first linked file and highlight all matches. Use ↑ and ↓ to move between files. Click a file to jump back to a matching node. The file tree shows direct links first, including tests. If there are none, it labels matches from the nearest linked descendants or, failing that, the closest linked ancestor.

The business tree previews the next level, including linked submaps. Use **+** to expand one level and **−** to collapse the deepest visible level. Click the map title at the top to switch maps. Projects without bindings show the map library in the first pane.

**Open maps on demand.** For a large project, you can [generate a map index](AGENT-GUIDE.md#private-github-projects) in the same private repository. The workbench automatically detects an index that matches the package on `main`. It loads the directory and home map first, then fetches other maps as you open them or locate files in a submap. Returning to a map at the same commit reuses the copy in memory. Without an index, the workbench opens the full package as before. Use **搜索全部节点** in the map library to search all maps. Export, full search and proposal review use the original `project.workspace.json`.

**Before sending.** Archiving removes the whole branch from the proposed package. Undo it before sending if you need to keep that branch. Split large requests into batches of up to 200 edits and 60,000 characters of JSON each.

**Returning to a project.** On HTTPS sites with [persistent sign-in enabled](SECURITY.md#github-sign-in), the GitHub App can keep you signed in with an encrypted, HttpOnly cookie. When you return in the same browser, the workbench checks the list of authorized repositories and the numeric ID before reopening your last project. Use **切换仓库 → 选择其他仓库** to switch repositories and stay signed in. The Worker renews short-lived access tokens as needed. A session lasts up to 30 days from sign-in or token renewal. Reloading the page alone does not extend it.

**Resume staged edits.** Even after closing the browser, you can reopen the same site and repository in the same browser profile with the same GitHub account. If the commit matches, the workbench restores your edits and batch note from `localStorage`. If `main` has moved, you can only export or discard the old batch. Switching repositories or signing out keeps saved batches. Sending a batch successfully, choosing **放弃全部** (Discard all) or undoing the last edit clears it.

**Keep a copy.** Unsent single-node messages stay in memory. If the workbench cannot verify your GitHub user ID or use local storage, new edits may also stay in memory. Copy any messages and choose **暂存 → 导出修改** to save the batch before leaving. The main **导出** button downloads only the package from `main`. Clearing site data or ending a private browsing session can erase drafts.

**Upgrading or using multiple windows.** If an older version is still open, refresh that tab and reopen the repository with the same account to migrate the batch. If another window has changed the batch, export any edits you need from the current tab before refreshing.

**On a shared browser**, others may read private text and file paths in saved batches. Export and discard each batch before choosing **断开** (Disconnect) or **退出** (Sign out). These clear the workbench session in this browser. Closing the tab can leave you signed in. Revoke app access separately in [GitHub settings](https://github.com/settings/applications).

**Access.** The browser reads project files and posts Issues and comments directly through GitHub. It keeps downloaded maps in memory, never writes repository files and never reads local folders. On static hosts or for read-only access, expand **使用细粒度令牌连接** and enter `owner/repo` and a short-lived token limited to the repository. Grant Contents read and only the Issues permissions you need. Manual tokens always stay in memory. Without persistent sign-in, GitHub App tokens also stay in memory. In either case, reconnect after a reload.

**Navigation.** The map list and flat submap lists group maps by directory. For example, `guide/setup` and `guide/faq` appear under `guide`. Directory groups are for navigation only. They follow the same layout as other branches, with the main path running right and siblings stacked below.

The theme follows your system by default. Choose light, dark or classic, or import and export a [custom theme](THEMES.md). The GitHub and local workbenches share your theme preference in the same browser on the same origin.

## Run from source

Use Node.js 24 and npm. Run these commands in a terminal.

```sh
git clone https://github.com/Stapleport/stapleport_mindmap.git
cd stapleport_mindmap
npm ci
npm run dev
```

Open [the local workbench](http://127.0.0.1:8742/desk.html). Stop the server with Ctrl+C. For static hosting, run `npm run build` and serve the contents of `dist/` over HTTPS. Use `npm run preview` to inspect that build locally on the same port.

For GitHub App sign-in, [deploy a same-origin Worker](SECURITY.md#self-hosting-github-sign-in) bundling `github-login.mjs` and its dependencies. Store `GITHUB_CLIENT_SECRET` as a Worker secret. To keep users signed in over HTTPS, add the optional Worker secret `GITHUB_SESSION_KEY`. Generate 32 independent random bytes and encode them as 64 hexadecimal characters. Keep both secrets out of the static assets.

## Use a project directory

### Open a remote project from the desktop

Install Node.js 24 and the [v2.5.1 source](https://github.com/Stapleport/stapleport_mindmap/tree/v2.5.1) on a trusted remote host. Verify the host key and test noninteractive login with your system OpenSSH client. In the [desktop app](desktop/README.md#connect), enter your SSH alias, the absolute path of an existing project directory and the absolute path of the Mindmap source root on that host. Select **打开工作台**. The app starts a helper over SSH. No workbench port, web build or connection code is needed.

For a project at `/home/dev/my-app`, the helper creates `/home/dev/my-app/.mindmap/` with a blank map on first use. If the directory already exists, the helper validates and reuses it. To start with a browser export, unpack it **before** the first connection using `node workspace.mjs project.workspace.json unpack /home/dev/my-app/.mindmap` from the remote Mindmap source root.

### Run a local project service

Use this option for browser access to a project directory or for a [manual SSH tunnel](desktop/README.md#manual-tunnel). From the Mindmap source root after `npm ci`, build the host UI in `dist-host/` and start the service on loopback. Only the public browser build in `dist/` is intended for static hosting.

```sh
npm run build:host
node workspace.mjs .mindmap init
npm run workbench -- --local .mindmap 8745
```

The middle command creates a **new sample**. Skip it for an existing workspace. To start from a browser export, replace it with `node workspace.mjs project.workspace.json unpack .mindmap`. Both initialization commands require a new directory. Replace `.mindmap` in the service command with the full workspace path if it is outside the Mindmap source root.

Open [the project workbench](http://127.0.0.1:8745/). To use the desktop app instead, launch it with `--allow-local` and select **本机服务**. In a second interactive terminal on the host, run `node server/web.mjs code 8745` and enter the code in the workbench. It grants write access. Keep it out of URLs, chat and logs.

### Back up a project

Browser copies and host projects are independent. After the first save, the host keeps the live state in `.mindmap/.live.json`. Stop writes and back up the entire directory, including hidden files and the matching `workspace.json`, `bindings.json` and `maps/`. Restore them together. Keep `.mindmap/` out of version control.

## Ask an agent to propose a change

Give your agent an authorized workspace copy and the [workspace skill](skills/mindmap-workspace/SKILL.md). The CLI and MCP tools can locate a node, retrieve its context and return a review file. Try the sample created above.

```sh
node workspace.mjs .mindmap workspace.list
node workspace.mjs .mindmap map.resolve '{"map":"v2","q":"旧稿冲突时保留两份内容"}'
node workspace.mjs .mindmap node.context '{"map":"v2","node":"conflicts"}'
```

Import a `*.review.json` file via **工程工作区** → **接收 AI 结果**. Check the wording and version, preview the change and decide whether to accept it. Accepting a proposal updates the map. Changes to source code are a separate step.

See the [agent guide](AGENT-GUIDE.md) for MCP, local search models and evidence checks. See [themes](THEMES.md), [retrieval tests](benchmark/README.md), [contributing](CONTRIBUTING.md) and [security](SECURITY.md) for more.

## License and support

The code is available under the [MIT License](LICENSE). Stapleport’s name and logos are separate brand assets. The code license grants no trademark rights.

If Mindmap helps you, [buy us a coffee](https://tools.stapleport.com/en/coffee/). Contributions are optional. The QR code encodes this EVM address only.

`0xc03aeE3D9B06fDeA463578ED1a765f42df2F50eA`

[<img src="docs/support-evm.png" width="144" alt="Stapleport EVM support address QR code">](https://tools.stapleport.com/en/coffee/)
