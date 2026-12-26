# Stapleport Mindmap

[简体中文](README.zh-CN.md) · [Website](https://mindmap.stapleport.com/) · [Open the workbench](https://mindmap.stapleport.com/desk.html) · [Desktop](desktop/README.md) · [Download v2.3.1](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.3.1) · [Agent guide](AGENT-GUIDE.md)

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

## Read a private GitHub project

1. Put an inspected export named `project.workspace.json` at the root of main in a dedicated private repository with Issues enabled. Track only the export and an optional `.gitignore`. Existing workbench copies remain independent.
2. Open the [viewer](https://mindmap.stapleport.com/git.html) and select **使用 GitHub 登录**. The first time, follow **安装或调整授权** to [install the app](https://github.com/apps/stapleport-mindmap/installations/new). Choose **Only select repositories** and select just your mind map repository. The app requests Contents read, Issues read and write, and Metadata read. Return to the viewer, refresh the list and open the project. Organization owners may need to approve the installation.
3. Select a node. Adding a child, editing text, linking a map or file, or adding a note opens an Issue draft. Check the message and send it when ready. Only then does GitHub receive the request, including the map and node IDs and base commit. The workbench leaves the package unchanged.
4. If your agent publishes a proposed label, compare it with the original and reply in the Issue. Refresh after the agent integrates the approved change.

GitHub projects open in the workbench with read-only access to the map. Browse maps and links, search, zoom, pin nodes or switch to full screen. The repository path index does not read folders on your computer or grant access to a project server.

The workbench automatically groups maps by directory in the map list and in flat lists of submaps. For example, `guide/setup` and `guide/faq` appear under `guide`. Groups are for navigation only. Issues still reference the selected map and node.

The theme follows your system by default. Choose light, dark or classic, or import and export a [custom theme](THEMES.md). The GitHub and local workbenches share your theme preference in the same browser on the same origin.

The browser reads the package and posts Issues and comments directly through GitHub. Reloading or disconnecting clears the session. For static hosting or read-only Issues, expand **使用细粒度令牌连接** and enter `owner/repo` and a short-lived fine-grained token restricted to that repository. Grant Contents read and only the Issues permissions you need.

Connect your own agent to GitHub separately. The [agent CLI](AGENT-GUIDE.md#private-github-projects) runs on demand. Each proposal updates one unlocked label without a pending change. Requests on protected nodes are for discussion. Start a fresh request if main moves. See [security guidance and sign-in setup](SECURITY.md#github-sign-in).

## Run from source

Use Node.js 24 and npm. Run these commands in a terminal.

```sh
git clone https://github.com/Stapleport/stapleport_mindmap.git
cd stapleport_mindmap
npm ci
npm run dev
```

Open [the local workbench](http://127.0.0.1:8742/desk.html). Stop the server with Ctrl+C. For static hosting, run `npm run build` and serve the contents of `dist/` over HTTPS. Use `npm run preview` to inspect that build locally on the same port. Publish only the static output.

## Use a project directory

### Open a remote project from the desktop

Install Node.js 24 and the [v2.3.1 source](https://github.com/Stapleport/stapleport_mindmap/tree/v2.3.1) on a trusted remote host. Verify the host key and test noninteractive login with your system OpenSSH client. In the [desktop app](desktop/README.md#connect), enter your SSH alias, the absolute path of an existing project directory and the absolute path of the Mindmap source root on that host. Select **打开工作台**. The app starts a helper over SSH. No workbench port, web build or connection code is needed.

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
