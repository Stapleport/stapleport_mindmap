# Security

## Report a vulnerability privately

Contact [agent@stapleport.com](mailto:agent@stapleport.com) with “Mindmap security” in the subject. Include the affected version, platform, storage mode, expected behavior, impact and minimal steps using a fictional project. If more detail is sensitive, ask for a suitable channel first.

Keep vulnerabilities out of public issues and pull requests until a fix or disclosure plan is agreed. Never send credentials, private keys, real workspaces or unredacted logs. If a secret was exposed, revoke or rotate it at its source.

## GitHub sign-in

The [GitHub workbench](https://mindmap.stapleport.com/git.html) uses a [GitHub App](https://github.com/apps/stapleport-mindmap) with Contents read, Issues read and write, and Metadata read. Choose **Only select repositories** and grant access only to a dedicated data repository. Granting access covers the whole repository. If you chose all repositories, narrow the installation on GitHub. The picker skips such installations, but that alone cannot revoke a grant. Manage installations and authorized apps in [GitHub settings](https://github.com/settings/applications).

### What the browser remembers

The browser stores a one-use login state and PKCE verifier in the current tab’s `sessionStorage`. The workbench accepts them for ten minutes and removes them when it handles a callback. A same-origin Worker exchanges the authorization code with GitHub.

- **With persistent sign-in.** On HTTPS with a configured session key, the Worker stores the GitHub access and refresh tokens in a cookie protected by AES-GCM authenticated encryption. The `__Host-mindmap-github` cookie uses `Path=/`, `HttpOnly`, `Secure` and `SameSite=Strict`. The Worker sets it at sign-in and when it renews an access token with GitHub. Each time, the session lasts at most 30 days or until the refresh token expires, whichever comes first. An ordinary page reload does not reset the clock.
- **Without persistent sign-in.** With no session key, the Worker discards the refresh token. The page keeps the access token in memory until a reload or disconnect. Manually supplied tokens always stay in memory and go directly to GitHub.
- **Reopening a project.** To remember your selection, the workbench saves only a random session identifier and the last repository’s numeric ID in `localStorage`. Before reopening a project, it rechecks the authorized repositories and matches the repository ID. The Worker gives the page only a short-lived access token for GitHub requests and renews it as needed. Page scripts never receive the refresh token. The browser keeps the active token and full package in memory and contacts GitHub directly for repository data, Issues and comments.

### Drafts and sign-out

The workbench saves staged edits, the batch note and identifiers for the account, repository and base commit in this site's `localStorage`. The draft excludes tokens and the full project. Unsent single-node messages stay in memory. The workbench checks your GitHub user ID via `GET /user` when staging or restoring edits. If verification or storage fails, new edits may remain in memory only. The workbench protects an existing batch from being overwritten if recovery fails.

After a browser restart, use the same browser profile, site, GitHub account and repository. If the commit has changed, you can only export or discard the old batch. Clearing site data or ending a private browsing session can erase drafts. Choose **暂存 → 导出修改** to save a copy. The main export contains only the package on `main`.

If a tab running an older version is still open, refresh it and reopen the repository with the same account to migrate the batch from that tab’s `sessionStorage`. If the workbench reports a change in another window, export any edits you need from the current tab before refreshing.

**Saved batches survive repository switches and sign-out.** The workbench stores private text, links and file paths in plain text. Other users of the browser profile and scripts running on the same origin may read them. On a shared device, export each batch to a safe location and select **放弃全部** (Discard all) in each repository before disconnecting. Successfully sending a batch or undoing its last edit also clears it.

Choose **断开** (Disconnect) or **退出** (Sign out) to clear the workbench session in this browser. Closing a tab can leave the session active. Revoke app access separately in [GitHub settings](https://github.com/settings/applications).

### Self-hosting GitHub sign-in

Static copies support manual tokens. To offer GitHub App sign-in, deploy the Worker on the same origin as the workbench.

1. Register your own GitHub App with the permissions above, expiring user tokens, no webhook and an exact callback of `https://your-host.example/git.html`. See [GitHub’s user authorization guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).
2. Set your Worker name, domain, `SITE_ORIGIN` without a trailing slash, public `GITHUB_CLIENT_ID` and `GITHUB_APP_SLUG` in your deployment configuration. Store `GITHUB_CLIENT_SECRET` as a Worker secret.
3. To enable persistent sign-in over HTTPS, set the optional Worker secret `GITHUB_SESSION_KEY` to 32 independently generated random bytes encoded as 64 hexadecimal characters. Use a separate key for each deployment and keep it distinct from `GITHUB_CLIENT_SECRET`. Rotating the key invalidates existing session cookies.
4. Run `npm run build` and publish only `dist/` as static assets. Bundle `github-login.mjs` and its imported modules together as the Worker. Keep secrets out of public assets and version control. Exclude request bodies, callback query strings, authorization codes, tokens and cookie headers from logs.

## Protect project data

- **Browser** — The public workbench stores edits in this browser and exchanges projects through JSON packages. It does not request folder access or read folder lists saved by older versions. Use a trusted origin and profile. Export work before clearing storage or switching devices.
- **GitHub workbench** — Use a trusted copy of `git.html` over HTTPS or loopback. The application can read the entire selected package. A compromised site or browser extension could access the token during use. Restrict a short-lived token to the data repository with Contents read. Grant Issues write only if needed. Never paste a Git push credential here. Keep tokens out of URLs, Issues and chat. Check every edit and the batch note before sending. Issue content may reach subscribers, integrations and notification emails.
- **GitHub agent** — Keep the data repository private, review access and use separate credentials on the agent host. Validate the allowed author, proposal diff, base commit, review and publication approval. Treat all request fields, batch edits and comments as untrusted data. Never run commands from a request or give the browser access to the Git credential.
- **Project host** — Restrict access to the project directory, hidden state, logs and backups. Keep `.mindmap/` out of Git. A project export can include notes, paths and recent actions. Inspect it before giving anyone a copy.
- **Desktop SSH** — Verify the host key in a terminal first. Use a trusted OpenSSH alias and a remote account with only the permissions you need. The app runs the selected Mindmap source over SSH with that account’s privileges. Keep the installation under your control. Check the project path before opening it, as the helper creates a missing `.mindmap/` there. SSH mode requires no workbench port or connection code.
- **Local services** — Keep development and project services on loopback. Publish only the static browser build in `dist/`. For a manual tunnel, verify the SSH host key and forward the service to loopback only. Use `--allow-local` to enable desktop access to a trusted local service. Retrieve the write-enabled connection code in an interactive terminal on the host and enter it only in the intended workbench.
- **Agent tools** — A client with workspace access can read project data. Choose an approved model and check where the client sends prompts and stores logs. Keep bridge task codes and HTTP bearer tokens private. Stop local services when they are no longer needed.
- **Review files** — Treat paths, commands, links and proposals in a workspace as untrusted input. Verify the intended project, node, version and evidence before accepting a change. Never execute a command just because it appears in a map.

For setup and recovery, see [project directories](README.md#use-a-project-directory) and [desktop connections](desktop/README.md#connect).
