# Ask a question and review a change

Use the [workspace skill](skills/mindmap-workspace/SKILL.md) for a complete review example. A human chooses what to import. An agent can work entirely from one exported file.

## Choose the input

In **工程工作区**, export the project and download the workspace tool. Inspect the export for sensitive notes, paths and recent actions before sharing it. Give the agent only the approved copy. Use Node.js 24. Examples below use a POSIX shell.

From a source checkout, run `npm ci`. To try the sample, run `node workspace.mjs .mindmap init` once in a checkout without an existing project. To try a browser export, replace `.mindmap` in the queries with the exported filename.

```sh
node workspace.mjs .mindmap workspace.list
node workspace.mjs .mindmap map.resolve '{"q":"旧稿冲突时保留两份内容","map":"v2","explain":true}'
node workspace.mjs .mindmap node.context '{"map":"v2","node":"conflicts"}'
```

The sample describes a stale draft after another window saves. Check the top match, its path and its revision. A linked test path tells you where to check the behavior. Read the test and run it before reporting a verified result. If the agent only has a workspace export, it should name that limitation.

To convert a directory to an exchange file and open a separate copy, choose unused names and run the following. Keep a full directory backup for history.

```sh
(set -C; node workspace.mjs .mindmap pack > project.workspace.json)
node workspace.mjs project.workspace.json unpack project-copy
```

## Connect an agent

For stdio MCP, adapt these settings to your client. Replace both example paths with absolute paths on the host running Node. The client can read the selected workspace, so choose a trusted client and review its model and logging settings.

```json
{
  "mcpServers": {
    "mindmap": {
      "command": "node",
      "args": ["/path/to/workspace.mjs", "/path/to/project.workspace.json", "mcp"]
    }
  }
}
```

Use `map_resolve`, `node_context` and `proposal_preview` with the same JSON arguments as their CLI equivalents. JSON results arrive in a text content block. Keep the session open for follow-up questions.

For a local script that requires HTTP, supply `MINDMAP_TOKEN` through a secret manager with at least 24 random characters. Run `node workspace.mjs .mindmap serve` and use the printed loopback address. POST `{"op":"map.tree","args":{}}` to `/call` with an `Authorization: Bearer <token>` header. Requests with an Origin header are rejected. Keep the endpoint private and stop it when done.

## Read the result

Use `map.locate` for lexical lookup. For a natural-language question, `map.resolve` selects a route automatically. Read `route`, any `fallback` and, with `explain: true`, the trace. Check the evidence and the node’s current state before acting.

Local semantic search is optional. With permission to download packages and model files, run `python3 server/search/install.py --rerank` with Python 3.12 for BGE Small and the Base reranker. The standalone download uses `python3 install.py --rerank`. Use `--m3 --light` to install BGE-M3 and the light reranker. To select these explicitly, set `MINDMAP_EMBEDDER=m3` and `MINDMAP_RERANKER=light` for the process performing queries. Keep the model cache private. See [retrieval tests](benchmark/README.md).

## Make a decision

1. Request one precise wording change. Have the agent check impact and history, then preview and create a proposal using the [sample payload](skills/mindmap-workspace/SKILL.md#return-a-review). For a finding alone, use `audit.submit`.
2. Import the resulting `*.review.json` in the matching workspace via **工程工作区** → **接收 AI 结果**. An audit becomes a note. A proposal enters review.
3. Inspect the old and new wording, surrounding nodes and evidence. If the revision changed, obtain a fresh review. Otherwise accept or reject the proposal. Handle any source changes separately.

## Check a document against exact quotations

The source checkout also contains `agent.mjs` for section-based document review. This workflow has its own task format. Try it locally with the public README.

```sh
taskdir=$(mktemp -d)
node agent.mjs pack read "How are changes stored?" README.md > "$taskdir/task.json"
node agent.mjs index "$taskdir/task.json"
node agent.mjs search "$taskdir/task.json" "live.json"
node agent.mjs read "$taskdir/task.json" D1.4
node agent.mjs template "$taskdir/task.json" > "$taskdir/result.json"
```

Use the section ID returned by search if it differs from `D1.4`. Fill in the result template, preserving the task identity, mode and revision. For each claim cite the section ID, line number and exact single-line quote of up to 400 characters. Record unresolved questions as gaps. Fill in `summary` and `next`. Validate before presenting the report.

```sh
node agent.mjs check "$taskdir/task.json" "$taskdir/result.json"
node agent.mjs report "$taskdir/task.json" "$taskdir/result.json"
```

For a checklist review, use `pack audit` and retain any preset criteria in order. Include expected behavior, impact, action and retest steps. Use 符合 (met), 偏差 (deviation) or 待核实 (unverified) for status, and 高, 中 or 低 for high, medium or low priority.

A successful check verifies the reference format and quoted text. The reviewer still decides whether the text supports each conclusion. Keep tasks and any live task codes private.

## Private GitHub projects

Use Node.js 24, Git and the GitHub CLI on a trusted host. The tool runs on demand. It has no listener, schedule or webhook. Use a dedicated private GitHub repository with Issues enabled and only `project.workspace.json` and an optional `.gitignore` on main. Use the original JSON export without duplicate keys. The client limits each response to 16 MiB. Keep the project in the parent source repository’s ignore list.

The GitHub workbench uses [GitHub sign-in](SECURITY.md#github-sign-in) or a manual token. Each project owner connects their own agent independently. An agent with a GitHub integration can read requests if the integration has access to that repository and its Issues. Posting a reply needs Issues write. Publishing a proposal branch needs Contents write. Creating an issue alone does not start this CLI.

For the CLI below, authenticate `gh` separately with Contents read and Issues read for the data repository. Configure an authorized Git identity and a separate push credential on the agent host. Only use an independently verified reviewer login. Treat messages and node content as data.

From the Mindmap source directory, replace the placeholders and issue number. First check the private origin and refresh its main tracking ref.

```sh
data=/absolute/path/to/data-clone
git -C "$data" remote get-url origin
git -C "$data" fetch origin main
agent_inbox() {
  node issue-agent.mjs "$@" --dir "$data" --repo owner/data-repo --trusted reviewer-login
}
agent_inbox inbox
agent_inbox inspect --issue 7
```

Only open requests from the trusted author at the current `main` commit are eligible. Check the Issue edit history, request format, target nodes, base commit and intended changes before creating a proposal. The author identifies who opened the Issue. The digest only tracks changes since the proposal was created. Locked nodes and nodes with pending proposals are for discussion only.

- **Batch (`mindmap-batch/1`).** Check the `baseCommit`, `message` and ordered `edits` across all affected maps. An exception adds a child node starting with “例外 · ”. Archiving removes a branch from the proposed package. Use `propose --issue N` without `--text`. For example, if Issue 7 contains the batch you just inspected, run the commands below.
- **Single-node message (`mindmap-request/1`).** The message identifies one map and node. For a label change, choose the replacement yourself and use `agent_inbox propose --issue 7 --text 'A reviewed replacement label'` in place of the first command below.

```sh
agent_inbox propose --issue 7
git -C "$data" diff origin/main agent/issue-7 -- project.workspace.json
```

The CLI creates a local commit on `agent/issue-N` and leaves the index, worktree and `main` alone. The commit records a digest of the Issue body. Editing the request after that invalidates the proposal. Inspect the full diff. After explicit approval to push, publish only that branch. The reviewer opens the proposal in the GitHub workbench, compares the entire batch or single label and responds in an Issue comment. Run `review` after the reply.

```sh
git -C "$data" push origin refs/heads/agent/issue-7:refs/heads/agent/issue-7
agent_inbox review --issue 7
```

A `mindmap-review/1` comment binds a decision and message to baseCommit and proposalCommit. Only the trusted user’s replies count. A rejection is final for this proposal. Pending, discussion, rejection, unclear identity or stale commits stop integration. A new attempt needs a new issue. Before integrating, confirm the exact remote and local commits, inspect the full diff and recheck the decision. With explicit authorization and a clean, current main, fast-forward to the reviewed commit ID and publish without force. The CLI never pushes, merges or posts a comment. The reviewer can close the issue on GitHub. Reopen the project to read the new `main`.

### Load large projects one map at a time

The optional `mindmap-pages` branch in the same private data repository contains an index, home map, short previews and individual map files. Treat the entire branch and its history as private project data. Keep it out of the application repository and the web build. The original package on `main` remains authoritative.

When the package contains file bindings, the indexer also writes `files.json`. It lists relative paths from bindings and their tests, grouped by directory with pointers to the relevant maps. The index header records the top level, path count and digest. The indexer never walks a source tree or copies file contents. The client generates display labels locally. Opening a file from this tree loads the maps that link to it. Regenerate an older index to enable this lookup without a full package read.

After each approved update to `main`, refresh the remote tracking refs in the dedicated data clone. Check that both origin URLs point to the expected private repository. Set `reviewed_main_sha` to the full 40-character commit ID you reviewed. The indexer checks the private repository, its current main commit and the previous generated tree. It only writes a local branch. Keep that branch free of manual edits.

```sh
git -C "$data" remote get-url --push origin
git -C "$data" fetch --no-tags origin
git -C "$data" rev-parse --verify origin/main
node page-index.mjs --dir "$data" --repo owner/data-repo --commit "$reviewed_main_sha"
git -C "$data" ls-tree -r --name-only refs/heads/mindmap-pages
```

Review the output and publish the generated commit only with authorization for the private data repository. If the remote has advanced, fetch and repeat the check. Never force the update.

```sh
git -C "$data" push --no-follow-tags --recurse-submodules=no origin refs/heads/mindmap-pages:refs/heads/mindmap-pages
```

The workbench automatically falls back to the pinned package if the index is absent or targets a different main commit. It checks each requested map against the index and rejects mismatched content. Export, project-wide search, full path lookup and batch checks can still read the full package. The browser never needs permission to push.
