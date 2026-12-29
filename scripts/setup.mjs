#!/usr/bin/env node
// Copies the WTK UI kit into a React project: the components, helpers, CSS files and the
// Tailwind config. Prints JSON.
//
// If the project already has code of its own, nothing is written at first. The JSON has
// `questions` instead, and every answer comes with the arguments to run this script with.
//
// node scripts/setup.mjs [--cwd <dir>] [--dry-run] [answers, see ANSWERS]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findImporters, importPath, listFiles, stemOf } from './lib/files.mjs'
import { describe, detectProject, findEntry, findUncommitted, SetupError } from './lib/project.mjs'
import { connectTailwind } from './lib/tailwind.mjs'

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../kit/react')
const KIT_UI = 'src/components/UI/'
const ANSWERS = {
  '--tailwind': ['install'],
  '--config': ['keep', 'replace'],
  '--ui': ['separate', 'merge', 'erase'],
  '--files': ['keep', 'replace']
}
const TAILWIND_IMPORT = /^.*@import\s+["']tailwindcss(?:\/[^"']*)?["'].*$/m

const readKit = (file) => fs.readFileSync(path.join(KIT, file), 'utf8')
const kitFiles = listFiles(KIT, () => true).sort()
const kitStems = new Set(kitFiles.filter((file) => file.startsWith(KIT_UI)).map(stemOf))

function parseArgs(argv) {
  // Slash commands pass everything the user typed as one string, which can be empty.
  const words = argv.flatMap((arg, i) => (argv[i - 1] === '--cwd' ? [arg] : arg.split(/\s+/).filter(Boolean)))
  const args = { cwd: process.cwd(), dryRun: false, continue: false, confirmErase: false }
  while (words.length) {
    const word = words.shift()
    if (word === '--dry-run') args.dryRun = true
    else if (word === '--continue') args.continue = true
    else if (word === '--confirm-erase') args.confirmErase = true
    else if (word === '--cwd' && words.length) args.cwd = path.resolve(words.shift())
    else if (ANSWERS[word]?.includes(words[0])) args[word.slice(2)] = words.shift()
    else if (ANSWERS[word]) throw new SetupError(`${word} needs one of: ${ANSWERS[word].join(', ')}.`)
    else throw new SetupError(`Unknown argument "${word}".`)
  }
  return args
}

const some = (files, count = 8) =>
  files.length > count ? `${files.slice(0, count).join(', ')} and ${files.length - count} more` : files.join(', ')
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`

/** Finds the project's own UI folder (UI, ui or Ui), or the one an earlier run put the kit in. */
function findUiFolder({ cwd, sourceDir, has }) {
  const parents = [...new Set([sourceDir, 'src/', 'app/', ''])].map((base) => `${base}components`).filter(has)
  const folders = parents.flatMap((parent) =>
    fs
      .readdirSync(path.join(cwd, parent), { withFileTypes: true })
      .filter((entry) => /^(ui|wtk|wtk-ui)$/i.test(entry.name))
      .map((entry) => ({
        dir: `${parent}/${entry.name}`,
        isLink: entry.isSymbolicLink(),
        files: entry.isDirectory() ? listFiles(cwd, () => true, `${parent}/${entry.name}`) : []
      }))
  )
  const isKit = ({ files }) => ['cx', 'boxedlist'].every((stem) => files.some((file) => stemOf(file) === stem))
  const kit = folders.find(isKit)
  if (kit) return { ...kit, hasKit: true }
  const own = folders.filter((folder) => /\/ui$/i.test(folder.dir))
  return own.find((folder) => folder.isLink || folder.files.length) ?? own[0]
}

/** Where every kit file goes. A separate folder also holds the Toaster, away from the project's own. */
function placeKit(project, uiDir) {
  const isSeparate = /\/wtk(-ui)?$/.test(uiDir)
  return Object.fromEntries(
    kitFiles.map((file) => {
      if (file.startsWith(KIT_UI)) return [file, `${uiDir}/${file.slice(KIT_UI.length)}`]
      if (file === 'src/components/Toaster.tsx') {
        return [file, `${isSeparate ? uiDir : path.posix.dirname(uiDir)}/Toaster.tsx`]
      }
      return [file, file.replace(/^src\//, project.sourceDir)]
    })
  )
}

/** Points a kit file's relative imports to where the other kit files went. */
function moveImports(content, kitFile, places) {
  return content.replace(/(from\s+['"])(\.[^'"]+)(['"])/g, (match, before, specifier, after) => {
    const base = path.posix.join(path.posix.dirname(kitFile), specifier)
    const target = ['.ts', '.tsx'].map((ext) => places[base + ext]).find(Boolean)
    if (!target) return match
    return `${before}${importPath(places[kitFile], target).replace(/\.tsx?$/, '')}${after}`
  })
}

function addImport(code, specifier) {
  const imports = [...code.matchAll(/^import\s+(?:[^'"]*?\sfrom\s+)?(['"])[^'"]+\1(;?)/gm)]
  const last = imports.at(-1)
  if (!last) return `import '${specifier}'\n${code}`
  const end = last.index + last[0].length
  return `${code.slice(0, end)}\nimport ${last[1]}${specifier}${last[1]}${last[2]}${code.slice(end)}`
}

/** Adds the kit's tokens, and the config if one is given, to a stylesheet that loads Tailwind. */
function wireStylesheet(css, { themeImport, configImport, replaceConfig }) {
  const insertAfterLast = (text, pattern, line) => {
    const last = [...text.matchAll(pattern)].at(-1)
    const end = last.index + last[0].length
    return `${text.slice(0, end)}\n${line}${text.slice(end)}`
  }
  let next = css
  if (!/@import\s+["'][^"']*\/theme\.css["']/.test(next.replace(/["']tailwindcss\/[^"']*["']/g, ''))) {
    next = insertAfterLast(next, new RegExp(TAILWIND_IMPORT.source, 'gm'), `@import '${themeImport}';`)
  }
  if (replaceConfig) {
    next = next.replace(/^(\s*@config\s+)["'][^"']*tailwind\.config\.\w+["']/m, `$1'${configImport}'`)
  }
  if (configImport && !/^\s*@config\s/m.test(next)) {
    next = insertAfterLast(next, /^\s*@import\s[^;]+;/gm, `@config '${configImport}';`)
  }
  return next
}

function setup(args) {
  const project = detectProject(args.cwd)
  const { cwd, has, read, sourceDir, framework, ownFiles } = project
  const isEmpty = ownFiles.length === 0
  const bases = [...new Set([sourceDir, 'src/', 'app/'])]

  const questions = []
  const deletes = []
  const writes = []
  const skipped = []
  const unchanged = []
  const todo = []
  const notes = []

  // A dry run doesn't stop at questions. It shows what the recommended answers would do.
  const answer = (id, recommended) => args[id] ?? recommended
  const gitWarning = (target) => {
    const uncommitted = findUncommitted(cwd, target)
    if (!uncommitted) return ' The project is not in git, so this cannot be undone.'
    if (uncommitted.length) return ` Not committed to git, so this cannot be undone for: ${some(uncommitted)}.`
    return ' It is committed to git, so it can be brought back.'
  }

  // The UI folder
  const ui = findUiFolder(project)
  const hasOwnUi = Boolean(ui && !ui.hasKit && (ui.files.length || ui.isLink))
  const sameNamed = hasOwnUi
    ? ui.files.filter((file) => path.posix.dirname(file) === ui.dir && /\.[jt]sx?$/.test(file) && kitStems.has(stemOf(file)))
    : []
  let uiDir = ui?.dir ?? `${sourceDir}components/UI`
  let overwriteUi = false

  if (hasOwnUi) {
    const parent = path.posix.dirname(ui.dir)
    const separate = has(`${parent}/wtk`) ? `${parent}/wtk-ui` : `${parent}/wtk`
    if (!args.ui) {
      const users = findImporters(cwd, ui.dir, bases, (name) => sameNamed.some((file) => stemOf(file) === name))
      questions.push({
        id: 'ui',
        question: `There is already a UI folder, ${ui.dir}, with ${plural(ui.files.length, 'file')}. Where should the kit go?`,
        options: [
          {
            label: 'Separate folder (recommended)',
            description: `Put the kit in ${separate} and leave ${ui.dir} as it is.`,
            args: '--ui separate'
          },
          {
            label: 'Same folder',
            description: sameNamed.length
              ? `Add the kit to ${ui.dir}. This replaces ${some(sameNamed.map((file) => path.posix.basename(file)))}${users.length ? `, used in ${plural(users.length, 'file')}: ${some(users, 4)}` : ''}.${gitWarning(ui.dir)}`
              : `Add the kit to ${ui.dir}. No file there has the same name, so nothing is replaced.`,
            args: '--ui merge'
          },
          ...(ui.isLink
            ? []
            : [{
                label: 'Erase and start clean',
                description: `Delete everything in ${ui.dir} and put the kit there. You see the full list and confirm first.`,
                args: '--ui erase'
              }])
        ]
      })
    }

    const choice = answer('ui', 'separate')
    if (choice === 'separate') uiDir = separate
    if (choice === 'merge') {
      overwriteUi = true
      const kept = new Set(kitFiles.filter((f) => f.startsWith(KIT_UI)).map((f) => `${ui.dir}/${f.slice(KIT_UI.length)}`))
      // button.tsx or Button.jsx would hide the kit's Button.tsx, or clash with it on macOS and Windows.
      deletes.push(...sameNamed.filter((file) => !kept.has(file)))
    }
    if (choice === 'erase') {
      if (ui.isLink) throw new SetupError(`${ui.dir} is a link to another folder, so it is not erased.`)
      overwriteUi = true
      deletes.push(...ui.files)
      const users = findImporters(cwd, ui.dir, bases)
      if (!args.confirmErase) {
        questions.push({
          id: 'erase',
          question: `Erase ${ui.dir}? This deletes ${plural(ui.files.length, 'file')}.${gitWarning(ui.dir)} ${
            users.length ? `Other files import from it and may stop working: ${some(users)}.` : 'No other file imports from it.'
          }`,
          files: ui.files,
          options: [
            { label: 'Yes, erase it', description: `Delete the ${plural(ui.files.length, 'file')}.`, args: '--confirm-erase' },
            { label: 'No, keep it', description: `Put the kit in ${separate} instead.`, args: '--ui separate', replaces: '--ui erase' }
          ]
        })
      }
      if (users.length) todo.push(`These files import from the erased ${ui.dir}: ${users.join(', ')}. Point them to the kit's components where one fits, and list the rest for the user.`)
    }
    if (choice === 'merge' && sameNamed.length) {
      const users = findImporters(cwd, ui.dir, bases, (name) => sameNamed.some((file) => stemOf(file) === name))
      if (users.length) todo.push(`These files use components that were replaced: ${users.join(', ')}. Adjust the imports and props to the kit's.`)
    }
  }

  const places = placeKit(project, uiDir)
  const mainCss = places['src/assets/main.css']
  const themeCss = places['src/assets/theme.css']

  // The Tailwind config
  const kitConfig = 'tailwind.config.ts'
  const ownConfig = project.config && project.read(project.config) !== readKit(kitConfig) ? project.config : undefined
  if (ownConfig && !args.config) {
    questions.push({
      id: 'config',
      question: `There is already a Tailwind config, ${ownConfig}. What should happen to it?`,
      options: [
        {
          label: 'Keep it (recommended)',
          description: "The kit works with it. The kit's own config is empty, because its colors and sizes are in theme.css.",
          args: '--config keep'
        },
        {
          label: 'Replace it',
          description: `Erase ${ownConfig} and use the kit's empty config. Its theme, plugins and other settings are lost.${gitWarning(ownConfig)}`,
          args: '--config replace'
        }
      ]
    })
  }
  const replaceConfig = Boolean(ownConfig) && answer('config', 'keep') === 'replace'
  if (replaceConfig && ownConfig !== kitConfig) deletes.push(ownConfig)
  const config = ownConfig && !replaceConfig ? ownConfig : kitConfig

  // A project that already loads Tailwind keeps its stylesheet. Loading it twice would
  // duplicate every style.
  const tailwindSheets = listFiles(cwd, (file) => file.endsWith('.css')).filter(
    (file) => !deletes.includes(file) && TAILWIND_IMPORT.test(read(file))
  )
  const existingSheet = tailwindSheets.includes(mainCss) ? undefined : tailwindSheets[0]

  const connection = connectTailwind(project, { mainCss, hasStylesheet: tailwindSheets.length > 0 })
  if (!project.tailwind && !isEmpty && !args.tailwind) {
    questions.push({
      id: 'tailwind',
      question: 'This project does not have Tailwind CSS, and the kit needs it. Shall I install Tailwind CSS 4 and set it up?',
      options: [
        {
          label: 'Yes, set it up',
          description: `Installs ${['tailwindcss', ...connection.packages].join(', ')}. Tailwind resets the browser's default styles, so existing pages can look different.`,
          args: '--tailwind install'
        },
        { label: 'No, stop', description: 'Nothing is changed.', args: null }
      ]
    })
  }

  // The files
  const replaceFiles = answer('files', 'keep') === 'replace'
  const plan = (file, content, overwrite) => {
    if (!has(file) || deletes.includes(file)) writes.push({ file, content, action: has(file) ? 'updated' : 'created' })
    else if (read(file) === content) unchanged.push(file)
    else if (overwrite) writes.push({ file, content, action: 'updated' })
    else skipped.push(file)
  }

  for (const kitFile of kitFiles) {
    let content = moveImports(readKit(kitFile), kitFile, places)
    if (kitFile === kitConfig) {
      if (config === kitConfig) plan(kitFile, content, replaceConfig || replaceFiles)
      continue
    }
    if (kitFile === 'src/assets/main.css') {
      if (existingSheet) continue
      content = content.replace('../../tailwind.config.ts', importPath(mainCss, config))
    }
    // In the Next.js App Router, files that use hooks have to say that they run in the browser.
    if (project.appRouter && /\buse[A-Z]\w*(<[^()]*>)?\(/.test(content)) content = `'use client'\n\n${content}`
    plan(places[kitFile], content, replaceFiles || (overwriteUi && kitFile.startsWith(KIT_UI)))
  }

  const waitsForUi = questions.some(({ id }) => id === 'ui' || id === 'erase')
  if (skipped.length && !args.files && !waitsForUi) {
    questions.push({
      id: 'files',
      question: `${skipped.length === 1 ? 'This file already exists and is' : 'These files already exist and are'} different from the kit's: ${some(skipped, 12)}. What should happen to ${skipped.length === 1 ? 'it' : 'them'}?`,
      options: [
        {
          label: 'Keep mine (recommended)',
          description: 'Leave them as they are. Kit components that need the kit\'s version may not work.',
          args: '--files keep'
        },
        {
          label: "Replace with the kit's",
          description: `Your content in them is lost.${findUncommitted(cwd, '.') ? '' : ' The project is not in git, so this cannot be undone.'}`,
          args: '--files replace'
        }
      ]
    })
  }

  // The stylesheet
  if (existingSheet) {
    const css = read(existingSheet)
    const wired = wireStylesheet(css, {
      themeImport: importPath(existingSheet, themeCss),
      // An own config that no stylesheet loads was not in use, so it is not switched on here.
      configImport: !ownConfig || replaceConfig ? importPath(existingSheet, config) : null,
      replaceConfig
    })
    plan(existingSheet, wired, true)

    if (!/var\(--color-window\)/.test(css)) {
      todo.push(
        `Set the page colors in ${existingSheet}, unless the project's own should stay: background-color: var(--color-window), color: var(--color-fg) and font-family: var(--font-sans) on body.`
      )
    }
    const tokenPattern = /--(?:color|font|text|radius)-[\w-]+(?=\s*:)/g
    const tokens = new Set(readKit('src/assets/theme.css').match(tokenPattern))
    const clashes = [...new Set(css.match(tokenPattern))].filter((name) => tokens.has(name))
    if (clashes.length) {
      notes.push(
        `${existingSheet} already defines ${clashes.join(', ')}, and the kit uses the same names. The later definition wins, so either the kit or the project's own styles will look different.`
      )
    }
    const usesDarkVariant = listFiles(cwd, (file) => /\.([jt]sx?|css|mdx?|astro)$/.test(file)).some(
      (file) => !deletes.includes(file) && /(^|[\s"'`])dark:[\w[-]/.test(read(file))
    )
    if (usesDarkVariant) {
      notes.push(
        'The project uses dark: classes. theme.css makes them follow data-theme on <html>: without data-theme="light", the page counts as dark.'
      )
    }
    if (tailwindSheets.length > 1) {
      notes.push(`Several stylesheets load Tailwind: ${tailwindSheets.join(', ')}. Only ${existingSheet} was changed.`)
    }
  } else if (framework === 'Astro') {
    const sheet = importPath('src/layouts/Layout.astro', mainCss)
    todo.push(`Import ${mainCss} at the top of the layout or page the components are used in, between the --- lines: import '${sheet}'.`)
  } else if (framework === 'TanStack Start' && !project.deps['@rsbuild/core']) {
    const root = findEntry(project)
    if (!root || !read(root).includes('assets/main.css')) {
      const sheet = root ? importPath(root, mainCss) : mainCss
      todo.push(`Load ${mainCss} in ${root ?? 'the root route'}: import appCss from '${sheet}?url', and add { rel: 'stylesheet', href: appCss } to links in head().`)
    }
  } else if (connection.importsCss) {
    const entry = findEntry(project)
    if (entry) {
      const code = read(entry)
      if (!/['"][^'"]*assets\/main\.css['"]/.test(code)) {
        plan(entry, addImport(code, importPath(entry, mainCss)), true)
      }
      const others = [...code.matchAll(/^import\s+['"]([^'"]+\.(?:css|s[ac]ss|less))['"]/gm)]
        .map((match) => match[1])
        .filter((file) => !file.endsWith('assets/main.css'))
      if (others.length) {
        todo.push(
          `${entry} also imports ${others.join(', ')}. Those styles win over the kit's. If the file is still the starter template's, remove its import. If it holds the user's own styles, ask first.`
        )
      }
    } else if (framework === 'Gatsby') {
      plan('gatsby-browser.js', `import './${mainCss}'\n`, false)
    } else {
      todo.push(`Import ${mainCss} in the file where the app starts. It could not be found.`)
    }
  }

  todo.push(...connection.todo)
  if (framework === 'Astro') {
    if (!project.deps['@astrojs/react']) todo.push('Add React support to Astro: npx astro add react')
    notes.push('In Astro, components that react to clicks need a client directive, like <Tabs client:load />. Use them together inside one React component.')
  }
  if (ownConfig && !replaceConfig) notes.push(`The project's own ${ownConfig} was kept. The kit's config is empty, so nothing is missing.`)
  if (project.react && project.react < 19) {
    notes.push(`The kit is made for React 19 and this project uses ${project.react}. Passing a ref to a component won't work.`)
  }
  if (!project.typescript) {
    notes.push('The components are TypeScript files, and this project does not have TypeScript installed. Most build tools still run them.')
  }

  const missing = ['tailwindcss', 'lucide-react', ...connection.packages].filter(
    (name) => !project.deps[name.replace(/(?<=.)@.*/, '')]
  )
  const add = project.packageManager === 'npm' ? 'install' : 'add'
  const install = missing.length ? `${project.packageManager} ${add} ${missing.join(' ')}` : null

  const hasWork = writes.length || deletes.length || missing.length || questions.length
  if (!isEmpty && !args.continue && hasWork) {
    questions.unshift({
      id: 'continue',
      question: `The project is not empty (${describe(project)}, ${plural(ownFiles.length, 'file')} of your own). Do you want me to continue?`,
      options: [
        { label: 'Yes, continue', description: 'I ask before replacing or erasing anything.', args: '--continue' },
        { label: 'No, stop', description: 'Nothing is changed.', args: null }
      ]
    })
  }

  const status = args.dryRun ? 'dry-run' : questions.length ? 'questions' : 'done'
  if (status === 'done') {
    for (const file of deletes) fs.rmSync(path.join(cwd, file))
    for (const { file, content } of writes) {
      const target = path.join(cwd, file)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content)
    }
  }

  const summary = {
    ok: true,
    status,
    project: {
      framework: framework ?? 'unknown',
      platform: project.platform,
      react: project.react,
      tailwind: project.tailwind,
      typescript: project.typescript,
      empty: isEmpty,
      components: `${uiDir}/`,
      stylesheet: existingSheet ?? mainCss
    }
  }
  if (status === 'questions') return { ...summary, questions }

  const written = new Set(writes.map(({ file }) => file))
  return {
    ...summary,
    ...(args.dryRun && { questions }),
    created: writes.filter(({ action }) => action === 'created').map(({ file }) => file),
    updated: writes.filter(({ action }) => action === 'updated').map(({ file }) => file),
    deleted: deletes.filter((file) => !written.has(file)),
    unchanged: unchanged.length,
    // These already exist with other content and were kept.
    skipped,
    install,
    todo,
    notes
  }
}

try {
  console.log(JSON.stringify(setup(parseArgs(process.argv.slice(2))), null, 2))
} catch (error) {
  if (!(error instanceof SetupError)) throw error
  console.log(JSON.stringify({ ok: false, error: error.message }, null, 2))
  process.exitCode = 1
}
