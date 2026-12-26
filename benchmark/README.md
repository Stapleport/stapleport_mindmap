# Reproduce a retrieval comparison

These scripts ask Chinese questions about the bundled V2 project map. Each row in [known](known.json), [fresh](fresh.json) or [blind](blind.json) pairs a question with one or more acceptable node IDs. The sets are public. A correct hit means a matching node appeared in the requested position. You still need to inspect its evidence to judge an answer.

## Start with a local check

Use a fresh checkout, Node.js 24 and a terminal in the repository root. Initialization requires a new directory. Keep the sample separate from any live workspace and out of Git.

```sh
npm ci
node --test test/retrieval.test.mjs
node workspace.mjs .mindmap init
node workspace.mjs .mindmap map.locate '{"map":"v2","q":"旧稿冲突时保留两份内容"}'
```

The lexical query works without model downloads. Check that the first hit points to `conflicts`. If the sample has changed, check the current labels and target IDs before comparing runs.

## Compare local search models

With approval for package and model downloads, use Python 3.12 and run the installer below. Initial model loading, indexing and tokenizer setup can take time. The tokenizer may fetch its encoding data on first use.

```sh
python3 server/search/install.py --benchmark --rerank
node benchmark/compare.mjs
node benchmark/evaluate.mjs
node benchmark/evaluate.mjs --auto
node benchmark/evaluate.mjs --mcp
```

| Command | Question |
| --- | --- |
| `compare.mjs` | How often do lexical, vector and hybrid search retrieve the target on the known and blind sets? |
| `evaluate.mjs` | How do lexical, hybrid and adaptive search compare on fresh and blind questions? |
| `evaluate.mjs --auto` | What does automatic routing select? A fallback invalidates this comparison. |
| `evaluate.mjs --mcp` | How does one `map_resolve` call compare with `map_locate` followed by `node_context` for the first hit? |

The MCP comparison calls the local handler in process. Its timings exclude external client transport and model generation. Both comparison scripts build their sample from the source checkout. Keep the sample revision fixed across runs. The commands above require no external document corpus.

## Read the output

Compare matching question sets. The evaluator labels the blind set `previous`. Divide first-hit and top-three counts by the number of questions to get rates. Median and 95th-percentile timings are in milliseconds. In the comparison table `top1` counts hits while `first` measures the average token cost of the list and first context. In the evaluator, `first` counts hits. Token counts estimate serialized tool responses using the benchmark tokenizer. They exclude the rest of a model conversation.

When reporting results, include the revision, question set, sample state, model names, runtime versions, hardware and whether caches were warm. Record any fallbacks or skipped modes. A change that speeds up a warm query may still slow down a first visit.

## Try a Markdown directory

Run a lexical search over the public examples. The book fair guide should be the first hit, `agent-system.md`.

```sh
node benchmark/evaluate.mjs examples --query '星湾书展' lexical
```

The document reader scans eligible Markdown files under the named directory. Only point it at material you have permission to process. Review both the input and the returned paths before sharing results. Filename exclusions and text filters can miss sensitive information.
