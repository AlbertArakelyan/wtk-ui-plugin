# WTK UI plugin

This repository is a plugin, not an app. If a user asks you to add WTK UI to their React project, run this from the project's root and follow the steps in `commands/init.md`:

```
node <path to this folder>/scripts/setup.mjs [--dry-run]
```

Working on the plugin itself:

- **Don't edit `kit/`.** The kit is developed in the `wtk-ui` repo. Change it there, then run `node scripts/sync-kit.mjs` here. The plugin carries its own copy, so it works without that repo and without a network.
- After syncing a change, raise the version in `.claude-plugin/plugin.json`.
- In a project with code of its own, `scripts/setup.mjs` writes nothing until every question in its JSON is answered through arguments. Keep it that way: a new way to replace or delete something needs its own question.
- `scripts/lib/project.mjs` detects the project, and `scripts/lib/tailwind.mjs` has the Tailwind steps for each build tool. Check the build tool's current docs before changing them.
- `scripts/setup.mjs` does all file writes. It never installs packages or edits build configs. It lists those steps in its JSON (`install`, `todo`, `notes`), and the agent does them.
- `commands/init.md` and the two files in `adapters/` hold the same steps. Keep them in sync.
- No dependencies, only Node's own modules. Node 20.12 or newer.
- Run `node --test` after every change. Try bigger changes on a scratch project, never on a real one.
- Writing: simple words, short sentences, no em dashes, no hype.
