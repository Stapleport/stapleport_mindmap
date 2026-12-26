# Security

## Report a vulnerability privately

Contact [agent@stapleport.com](mailto:agent@stapleport.com) with “Mindmap security” in the subject. Include the affected version, platform, storage mode, expected behavior, impact and minimal steps using a fictional project. If more detail is sensitive, ask for a suitable channel first.

Keep vulnerabilities out of public issues and pull requests until a fix or disclosure plan is agreed. Never send credentials, private keys, real workspaces or unredacted logs. If a secret was exposed, revoke or rotate it at its source.

## Protect project data

- **Browser** — The public workbench stores edits in this browser and exchanges projects through JSON packages. It does not request folder access or read folder lists saved by older versions. Use a trusted origin and profile. Export work before clearing storage or switching devices.
- **Project host** — Restrict access to the project directory, hidden state, logs and backups. Keep `.mindmap/` out of Git. A project export can include notes, paths and recent actions. Inspect it before giving anyone a copy.
- **Desktop SSH** — Verify the host key in a terminal first. Use a trusted OpenSSH alias and a remote account with only the permissions you need. The app runs the selected Mindmap source over SSH with that account’s privileges. Keep the installation under your control. Check the project path before opening it, as the helper creates a missing `.mindmap/` there. SSH mode requires no workbench port or connection code.
- **Local services** — Keep development and project services on loopback. Publish only the static browser build in `dist/`. For a manual tunnel, verify the SSH host key and forward the service to loopback only. Use `--allow-local` to enable desktop access to a trusted local service. Retrieve the write-enabled connection code in an interactive terminal on the host and enter it only in the intended workbench.
- **Agent tools** — A client with workspace access can read project data. Choose an approved model and check where the client sends prompts and stores logs. Keep bridge task codes and HTTP bearer tokens private. Stop local services when they are no longer needed.
- **Review files** — Treat paths, commands, links and proposals in a workspace as untrusted input. Verify the intended project, node, version and evidence before accepting a change. Never execute a command just because it appears in a map.

For setup and recovery, see [project directories](README.md#use-a-project-directory) and [desktop connections](desktop/README.md#connect).
