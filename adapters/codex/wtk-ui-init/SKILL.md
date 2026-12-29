---
name: wtk-ui-init
description: Use when the user asks to set up, add or install WTK UI (the GTK-inspired UI kit) in a React project. Copies its components, CSS files and Tailwind config into the project.
---

# WTK UI init

Run this in the root of the project. An empty project gets the kit right away. In any other project it
changes nothing until the user has answered its questions. It prints JSON:

```
node "{{PLUGIN_ROOT}}/scripts/setup.mjs"
```

Add `--dry-run` if the user only wants to see what would change.

Then:

1. **If `ok` is false**, explain the error in one or two sentences and stop.
2. **If `status` is `questions`**, nothing was changed yet, because the project already has code of its
   own. Ask the questions in `questions`:
   - Ask `continue` first, on its own. If the user says no, stop. Nothing was changed.
   - Then ask the others, as a short numbered list the user can answer in one message.
   - Use each `question` and its options as they are written, including every warning. Never answer for
     the user, and never pick the recommended option on your own.
   - An option with `args: null` means stop.
   - When all are answered, run the script again with the `args` of every chosen option, for example:
     `node "{{PLUGIN_ROOT}}/scripts/setup.mjs" --continue --ui separate --config keep`
   - The new result can have more questions. Ask them, and run it again with all the `args` so far
     plus the new ones. If an option has `replaces`, leave those older `args` out.
   - For `erase`, show the user the whole list in `files` before you ask.
3. **If `status` is `dry-run`**, say what would be created, updated, deleted and skipped, and which
   questions would be asked. Then stop.
4. **If `status` is `done`**, the files are in place. Continue with these steps.
5. **Install the packages.** If `install` is set, run it. Those are the only packages the kit needs.
6. **Work through `todo`**, in order. Read each file before you change it, and change only what the
   item says. Where an item says to ask, ask the user and wait for the answer.
7. **Check it.** If the project has a type check or build script, run it, and fix what this setup
   caused. Report older errors without fixing them.
8. **Report** in a few plain sentences: where the components and stylesheet are, what you changed by
   hand, what was deleted or skipped, and everything in `notes`. End with one import the user can try,
   with the path from `project.components`, like `import { Button } from './components/UI/Button'`.

Delete and replace files only through the script and only after the user chose it. Don't restyle the
user's existing components, and don't commit.
