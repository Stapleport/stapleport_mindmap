# Desktop client

[Back to Mindmap](../README.md) · [中文入门](../README.zh-CN.md) · [Releases](https://github.com/Stapleport/stapleport_mindmap/releases)

The desktop app opens a remote project over system OpenSSH by default. It starts a helper on the host for the duration of the session. The app displays the map locally and saves edits on the host. You can also opt in to a [local service](#local-service).

| Target | Package | After extraction |
| --- | --- | --- |
| Windows x64 | `Stapleport-Mindmap-2.1.0-win32-x64.zip` | Keep the folder together and run `Stapleport Mindmap.exe` |
| macOS Apple silicon | `Stapleport-Mindmap-2.1.0-darwin-arm64.zip` | Open `Stapleport Mindmap.app` |
| macOS Intel | `Stapleport-Mindmap-2.1.0-darwin-x64.zip` | Open `Stapleport Mindmap.app` |

Compare the archive’s SHA-256 digest with the matching `.sha256` file from a trusted release. Both macOS builds require macOS 13 or later. The Windows build lacks a publisher signature. macOS builds use ad hoc signing and have no Apple notarization. If your system blocks the app, keep its protections enabled and use the [browser with a manual tunnel](#manual-tunnel).

## Connect

Use a trusted remote machine with POSIX paths and Node.js 24 available to noninteractive SSH sessions. Install the complete [v2.1.0 source tree](https://github.com/Stapleport/stapleport_mindmap/tree/v2.1.0) there. The source root should contain `server/ssh.mjs`. No remote web build or listening workbench service is needed.

Set up an alias in your system OpenSSH config with your username, SSH port and identity. Windows requires the OpenSSH Client. Verify the host key in a terminal first. Then check that your key or SSH agent works without a prompt, replacing `work` with your alias.

```sh
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes work node --version
```

Expect only the Node.js version on standard output. Extra text from startup scripts can interrupt the session. Open the app and fill in these fields.

| Field | Example | What to enter |
| --- | --- | --- |
| SSH 主机别名 | `work` | The alias alone. Put the username and port in your OpenSSH config. |
| 远端工程目录 | `/home/dev/my-app` | An existing, writable project directory. Enter the absolute path to the parent of `.mindmap/`. Spaces and Chinese characters are supported. |
| 远端 Mindmap 源码根目录 | `/opt/stapleport_mindmap` | The absolute path to the installed source root. Use only ASCII letters, digits, slashes, underscores, hyphens and periods. |

Use full paths without trailing slashes, `.` or `..` segments. The project path must be free of symlinks. The filesystem root and paths containing a `.mindmap` component are rejected.

Select **打开工作台**. The app runs `node /opt/stapleport_mindmap/server/ssh.mjs --stdio` over SSH using the source path you entered. It sends project requests over that session. There is no connection code or port forwarding to configure. The SSH helper uses text search without a vector model.

- For a new project, the helper creates `.mindmap/` with one root node named after the directory. To start from a [browser export](../README.md#use-a-project-directory), unpack it before opening the project.
- For an existing `.mindmap/`, the helper validates and opens it. If validation fails, check the path, permissions and [backup](../README.md#back-up-a-project). Preserve the original files.
- Wait for saves to finish before closing the workbench. Closing it ends the SSH session. If a connection drops during a save, reconnect and check the current revision before repeating the edit.

## Local service

For a local workspace, follow the [setup instructions](../README.md#run-a-local-project-service). With dependencies installed and an existing `.mindmap/`, run these commands from the Mindmap source root on the host.

```sh
npm run build:host
npm run workbench -- --local .mindmap 8745
```

Open [the workbench in a browser](http://127.0.0.1:8745/) or quit the desktop app and restart it with `--allow-local`. Run the appropriate command from the directory containing the executable or app bundle.

| Platform | Command |
| --- | --- |
| Windows PowerShell | `& ".\Stapleport Mindmap.exe" --allow-local` |
| macOS Terminal | `open "./Stapleport Mindmap.app" --args --allow-local` |
| Development in `desktop/` | `npm start -- --allow-local` |

In the launcher choose **本机服务**, enter `8745` and select **打开工作台**. In another interactive terminal on the host, run `node server/web.mjs code 8745`. Enter the code only in the intended workbench. It grants write access.

## Manual tunnel

To use a service running on a remote host, first start the [local service](#local-service) there. From the Mindmap source root on your computer, run the following command with your SSH alias. The ports are local first, then remote.

```sh
npm run tunnel -- my-project 8746 8745
```

Open [the forwarded workbench](http://127.0.0.1:8746/) or start the app with `--allow-local` and choose **本机服务** on port `8746`. Retrieve the code on the remote host with `node server/web.mjs code 8745`, using the remote port. Close the workbench and stop the tunnel with Ctrl+C when finished.

## Develop and package

Use Node.js 24. Run `npm ci` and `npm run build:host` in the repository root first. Then run the following commands in `desktop/`.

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
