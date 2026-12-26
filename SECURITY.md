# Security

## Report a vulnerability privately

Contact [agent@stapleport.com](mailto:agent@stapleport.com) with “Mindmap security” in the subject. Include the affected version, platform, storage mode, expected behavior, impact and minimal steps using a fictional project. If more detail is sensitive, ask for a suitable channel first.

Keep vulnerabilities out of public issues and pull requests until a fix or disclosure plan is agreed. Never send credentials, private keys, real workspaces or unredacted logs. If a secret was exposed, revoke or rotate it at its source.

## Protect project data

- **Browser** — The workbench saves local edits in the current site’s browser storage. Use a trusted origin and profile. Export work before clearing storage or switching devices.
- **Project host** — Restrict access to the project directory, hidden state, logs and backups. Keep `.mindmap/` out of Git. A project export can include notes, paths and recent actions. Inspect it before giving anyone a copy.
- **Connections** — Keep development and project services on loopback. For remote use, verify the SSH host key and forward the port. Only connect the desktop client to hosts you trust. The workbench code grants write access. Retrieve it from an interactive terminal on the host and enter it only in the intended workbench.
- **Agent tools** — A client with workspace access can read project data. Choose an approved model and check where the client sends prompts and stores logs. Keep bridge task codes and HTTP bearer tokens private. Stop local services when they are no longer needed.
- **Review files** — Treat paths, commands, links and proposals in a workspace as untrusted input. Verify the intended project, node, version and evidence before accepting a change. Never execute a command just because it appears in a map.

For setup and recovery, see [project directories](README.md#use-a-project-directory) and [desktop connections](desktop/README.md#connect).
