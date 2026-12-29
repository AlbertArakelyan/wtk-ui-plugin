# WTK UI plugin

Adds [WTK UI](https://wtk.albertarakelyan.com), a GTK-inspired UI kit, to your React project with one command. Works with Claude Code, Codex and OpenCode, or without an agent.

It copies the files into your project, and from then on they are your code to change:

- **18 components** and the small helper they share, in `src/components/UI/`
- **Two CSS files**, `theme.css` with the colors, text sizes and corners for dark and light mode, and `main.css`, which loads it with Tailwind
- **`tailwind.config.ts`**
- **Helpers** for toasts and for switching between dark and light mode

All files are inside the plugin, so nothing is downloaded from the website.

WTK UI is not only for React. It's just the first version, and other frameworks are coming soon.

## Requirements

- A React project, ideally React 19 with TypeScript
- Tailwind CSS 4, or no Tailwind yet
- Node 20.12 or newer

## Supported projects

Init finds out by itself which build tool you use and whether Tailwind is installed and connected.

- **Vite**, also inside **Tauri** and **Electron** apps
- **Next.js**, with the App Router or the Pages Router
- **React Router**, **Remix**, **TanStack Start**, **Astro** and **Gatsby**
- **Rsbuild**, **Rspack**, **webpack** and **Parcel**
- **Create React App** and anything else, through Tailwind's command line tool

A project with Tailwind CSS 3 has to be [upgraded](https://tailwindcss.com/docs/upgrade-guide) first. React Native is not supported.

## Install

### Claude Code

```
/plugin marketplace add AlbertArakelyan/wtk-ui-plugin
/plugin install wtk-ui@wtk-ui
```

From a local folder: `/plugin marketplace add ~/wtk-ui-plugin`. To try it for one session: `claude --plugin-dir ~/wtk-ui-plugin`.

### Codex and OpenCode

Clone the repo to a place where it can stay, because the installed command points to it:

```
git clone https://github.com/AlbertArakelyan/wtk-ui-plugin.git ~/wtk-ui-plugin
node ~/wtk-ui-plugin/scripts/install.mjs --target codex
node ~/wtk-ui-plugin/scripts/install.mjs --target opencode
```

## Use

Open your React project and run:

| Agent | Command |
| --- | --- |
| Claude Code | `/wtk-ui:init` |
| OpenCode | `/wtk-ui-init` |
| Codex | "set up WTK UI" |

Add `--dry-run` to only see what would change.

The agent copies the kit, installs the missing packages (`tailwindcss`, `lucide-react` and Tailwind's package for your build tool), and connects Tailwind to your build. Then try it:

```tsx
import { Button } from './components/UI/Button'

<Button variant="accent">It works</Button>
```

## If your project is not empty

In a fresh project, the kit is copied right away. If you already have code of your own, init first asks if it should continue, and then only what applies to your project:

| What it finds | What you can choose |
| --- | --- |
| No Tailwind | Install and set it up, or stop |
| A UI folder, like `components/ui` | Put the kit in a separate `components/wtk` folder, add it to yours, or erase yours and start clean |
| A Tailwind config | Keep it, or replace it |
| Other files with the same names | Keep them, or replace them |

Nothing is changed until you have answered. Before erasing a UI folder, it lists every file, tells you which other files import from it and whether git could bring it back, and asks once more.

If you already use Tailwind, your stylesheet is kept. It only gets the lines that load `theme.css` and the config. If you use the same token names, or `dark:` classes, you get a warning. In the Next.js App Router, components that use hooks get a `'use client'` line. Init never commits.

## Without an agent

Run the script from your project. If it prints `questions`, run it again with the `args` of your answers. Then do the steps it lists under `install` and `todo`.

```
node ~/wtk-ui-plugin/scripts/setup.mjs
```

## Updating

The kit in your project doesn't update on its own. After updating the plugin, run init again. It adds files you haven't got yet, and asks before it replaces files that differ, because those can have your own changes.

- **Claude Code:** `/plugin marketplace update wtk-ui`
- **Codex and OpenCode:** `git pull` in the clone, then run `install.mjs` again

## License

MIT. See [LICENSE](LICENSE).
