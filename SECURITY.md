# Security

## Report a vulnerability privately

Contact [agent@stapleport.com](mailto:agent@stapleport.com) with “Mindmap security” in the subject. Include the affected version, platform, storage mode, expected behavior, impact and minimal steps using a fictional project. If more detail is sensitive, ask for a suitable channel first.

Keep vulnerabilities out of public issues and pull requests until a fix or disclosure plan is agreed. Never send credentials, private keys, real workspaces or unredacted logs. If a secret was exposed, revoke or rotate it at its source.

## GitHub sign-in

The [GitHub workbench](https://mindmap.stapleport.com/git.html) uses a [GitHub App](https://github.com/apps/stapleport-mindmap) with Contents read, Issues write and Metadata read. Choose **Only select repositories** and grant access only to a dedicated data repository. Granting access covers the whole repository. If you chose all repositories, narrow the installation on GitHub. The picker skips such installations, but that alone cannot revoke a grant. Manage installations and authorized apps in [GitHub settings](https://github.com/settings/applications).

The browser stores a one-use login state and PKCE verifier in the current tab's session storage. The workbench accepts them for ten minutes and removes them when it handles a callback. A same-origin Worker exchanges the authorization code with GitHub. It handles the short-lived user token in transit, returns only that token to the workbench and discards the refresh token. The browser keeps the access token in memory and calls GitHub directly for repository data and Issues. Reloading clears the access token. To revoke access, use GitHub settings.

The workbench uses the current tab’s `sessionStorage` for unsent edits and the batch note. These may include private text, links or paths. The full package and access token stay in memory. The workbench requests your user ID from GitHub’s `GET /user` when you start editing or restore a batch. If identification or storage fails, new edits stay in memory and a reload loses them. To resume a stored batch, sign in to the same account in the original tab and reopen the same repository at the same commit. Discard unwanted edits in **暂存** before leaving a shared device.

Static copies support manual tokens. To host sign-in, register your own GitHub App with the permissions above, expiring user tokens, no webhook and an exact callback of `https://your-host.example/git.html`. Set your Worker name, domain, `SITE_ORIGIN` without a trailing slash, public `GITHUB_CLIENT_ID` and `GITHUB_APP_SLUG` in your deployment configuration. Set `GITHUB_CLIENT_SECRET` through Worker secrets. Build the public assets with `npm run build` and serve them together with `github-login.mjs`. Keep request bodies, authorization codes, tokens and callback query strings out of logs. Never bundle secrets with assets. See [GitHub's user authorization guide](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app).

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
