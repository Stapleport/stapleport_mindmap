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
