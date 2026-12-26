# Changelog

## 2.1.0

- The desktop client now opens remote projects over system SSH by default. Enter the host alias, project directory and Mindmap source root. The remote helper runs under Node.js 24 without a listening workbench service or a connection code.
- Opening a project creates a blank map in a missing `.mindmap/` directory. Existing workspaces are validated and reused.
- `npm run build` produces the browser-only site in `dist/`. For a local project service, run `npm run build:host` to create `dist-host/`, then `npm run workbench -- --local .mindmap 8745` with an existing workspace. The connection code and manual tunnel commands are unchanged.
- Launch the desktop client with `--allow-local` to access a local or manually forwarded service. See the [desktop guide](desktop/README.md).

## 2.0.1

- The browser workbench opens a blank map with a single root node on first use. Browser mode saves edits locally without connecting to a project server.
- Select **示例工程** (Example project) in the top bar to open the nine built-in maps and revisit earlier edits to them. Existing example links still work.
- Desktop launchers remain at [v2.0.0](https://github.com/Stapleport/stapleport_mindmap/releases/tag/v2.0.0).

## 2.0.0

First public release of Stapleport Mindmap.

- Explore related maps from a project overview and follow links between business rules and files.
- Preview edits side by side before accepting, rejecting or archiving a branch.
- Run in the browser or start a local project host. The desktop launcher connects to a running host directly or over SSH.
- Let a coding agent read scoped context, search related evidence and propose changes for human review. Local vector models are optional.
- Start with the included example projects or import a supported tree JSON file. Back up the original before importing. Importing a tree does not transfer server history, permissions, pending reviews or browser storage.
