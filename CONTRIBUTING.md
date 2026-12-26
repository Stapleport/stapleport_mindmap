# Contributing to Stapleport Mindmap

Small, reproducible examples are particularly helpful. Show the starting map, the action, what you expected and what happened. Include the browser or client version, operating system and storage mode. Please use fictional data and remove access codes, local paths and identifying details from screenshots and logs. Report security problems [privately](SECURITY.md).

## Work locally

Use Node.js 24. From the repository root, run the following commands.

```sh
npm ci
npm run dev
```

Open [the workbench](http://127.0.0.1:8742/desk.html). Keep development servers local. Use `npm run dev:bk` only for work on the local agent bridge. For the Electron launcher, follow the [desktop instructions](desktop/README.md).

Before changing a module, inspect its callers and associated tests. For example, to investigate how a window stays in sync, run the following.

```sh
npm run impact -- src/mod/windows/desk-sync.ts
```

Keep reusable project behavior in the core and user interface behavior in the appropriate view or module. Update [the project map](src/core/project/v2-project.ts) and its file bindings when adding features. Use the architecture check to catch unmapped files or invalid dependencies. Keep sample data small and synthetic. Never commit a working `.mindmap/` directory or a real project export.

## Check a change

| Command | What it checks |
| --- | --- |
| `npm run check` | TypeScript and the architecture index |
| `node --test test/workspace.test.mjs` | One focused suite for workspace behavior |
| `npm test` | All root test suites |
| `npm run verify` | Checks, indexed tests and a web build with results from that run |

For a UI change, open the affected example in a clean browser profile and try it with the keyboard. Check a narrow window, reload after an edit and confirm the correct project reopens. For changes to storage, try an export and import into a separate project. Include a regression test for any case that could lose work.

In your pull request, explain the user-visible change, the smallest way to reproduce it and the checks you ran. Mention any platforms or scenarios that remain untested. Update both entry guides when commands or setup steps change. Keep code and fixtures compatible with the [MIT license](LICENSE) and respect the [brand notice](NOTICE).
