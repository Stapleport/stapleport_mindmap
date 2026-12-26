# Desktop client

[Back to Mindmap](../README.md) · [中文入门](../README.zh-CN.md) · [Releases](https://github.com/Stapleport/stapleport_mindmap/releases)

The Electron client opens the workbench served by a trusted project host. The host provides the UI, reads the workspace and saves changes. The launcher can use a local port or open an SSH tunnel. A browser connected to the same host can open the same project.

| Target | Package | After extraction |
| --- | --- | --- |
| Windows x64 | `Stapleport-Mindmap-2.0.0-win32-x64.zip` | Keep the folder together and run `Stapleport Mindmap.exe` |
| macOS Apple silicon | `Stapleport-Mindmap-2.0.0-darwin-arm64.zip` | Open `Stapleport Mindmap.app` |
| macOS Intel | `Stapleport-Mindmap-2.0.0-darwin-x64.zip` | Open `Stapleport Mindmap.app` |

Compare the archive’s SHA-256 digest with the matching `.sha256` file from a trusted release. Both macOS builds require macOS 13 or later. The Windows build lacks a publisher signature. macOS builds use ad hoc signing and have no Apple notarization. If your system blocks the app, keep its protections enabled and open the host in a browser.

## Connect

1. On the host, follow [the setup instructions](../README.md#use-a-project-directory). For an existing project with a current web build, run `npm run workbench -- .mindmap 8745` from the repository root. Start just one service per port.
2. Choose **本机服务** for a host on your computer or a tunnel you already started. Enter the local port. For **远程 SSH**, enter a trusted alias from your system OpenSSH config and the remote **workbench** port. Configure the SSH port and identity in OpenSSH. First verify the host key in a terminal and check that noninteractive login works. Windows requires the OpenSSH client for this mode.
3. Click **打开工作台**. In a separate interactive terminal on the host, run `node server/web.mjs code 8745`. Enter the code in the workbench and check the host in the footer before editing. Use the actual host port if you changed it.
4. Check that your changes are saved before disconnecting. Closing the client ends the SSH process it started. A tunnel you started separately stays under your control. A dropped connection may lose unsaved drafts.

For a manual tunnel, run this on the client computer from the repository root. Replace `my-project` with your SSH alias. The ports are local first, then remote.

```sh
npm run tunnel -- my-project 8746 8745
```

After SSH connects, open [the forwarded workbench](http://127.0.0.1:8746/) or use **本机服务** with port 8746. End the tunnel with Ctrl+C after disconnecting.

## Develop and package

Use Node.js 24. Build the web app in the repository root first. Then run the following commands in `desktop/`.

```sh
npm ci
npm test
npm run smoke
npm start
```

The smoke test needs a graphical session. On a headless Linux host with Xvfb, use `xvfb-run -a npm run smoke`. To package a target, run one of these commands.

```sh
npm run build -- win32-x64
npm run build -- darwin-arm64 darwin-x64
```

The packager writes ZIPs and checksums to `desktop/release/`. Omitting the targets builds all three. macOS uses `codesign`. Cross-building for macOS requires `rcodesign` or the `RCODESIGN` override. Test launch, signing and SSH on each target system. The launcher package contains no workspace, models or project host.
