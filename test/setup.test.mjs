// Runs setup.mjs on small made-up projects in a temporary folder: node --test
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function project(t, files) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'wtk-ui-'))
  t.after(() => fs.rmSync(cwd, { recursive: true }))
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
    const text = typeof content === 'string' ? content : JSON.stringify(content)
    fs.writeFileSync(path.join(cwd, file), text)
  }
  return {
    cwd,
    has: (file) => fs.existsSync(path.join(cwd, file)),
    read: (file) => fs.readFileSync(path.join(cwd, file), 'utf8'),
    write: (file, text) => fs.writeFileSync(path.join(cwd, file), text),
    git: (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd }),
    init: (...args) => {
      const script = path.join(ROOT, 'scripts/setup.mjs')
      return JSON.parse(spawnSync('node', [script, ...args], { cwd, encoding: 'utf8' }).stdout)
    }
  }
}

const kit = (file) => fs.readFileSync(path.join(ROOT, 'kit/react', file), 'utf8')
const ids = (result) => result.questions.map(({ id }) => id)
const pick = (result, id, start) =>
  result.questions.find((q) => q.id === id).options.find(({ label }) => label.startsWith(start))

const pkg = (deps) => ({ dependencies: { react: '^19.0.0', ...deps } })
const empty = {
  'package.json': pkg({ vite: '^8.0.0' }),
  'index.html': '<script type="module" src="/src/main.tsx"></script>',
  'src/main.tsx': "import './index.css'\nimport App from './App.tsx'\n\nrender(App)\n",
  'src/App.tsx': 'export default function App() {}\n',
  'src/index.css': 'body { color: red; }\n'
}
const filled = {
  ...empty,
  'package.json': pkg({ vite: '^8.0.0', tailwindcss: '^4.0.0', '@tailwindcss/vite': '^4.0.0' }),
  'vite.config.ts': "import tailwindcss from '@tailwindcss/vite'",
  'src/index.css': '@import "tailwindcss";\n@config "../tailwind.config.js";\n',
  'tailwind.config.js': 'module.exports = { theme: {} }',
  'src/components/ui/button.tsx': 'export const Button = 1',
  'src/components/ui/dropdown.tsx': 'export const Dropdown = 1',
  'src/pages/Home.tsx': "import { Button } from '@/components/ui/button'\n",
  'src/pages/Menu.tsx': "import { Dropdown } from '../components/ui/dropdown'\n"
}

test('copies the whole kit into an empty project without questions', (t) => {
  const p = project(t, { ...empty, 'yarn.lock': '' })
  const result = p.init('')
  assert.equal(result.status, 'done')
  assert.equal(result.created.length, 25)
  assert.equal(p.read('src/components/UI/Button.tsx'), kit('src/components/UI/Button.tsx'))
  assert.equal(p.read('src/components/Toaster.tsx'), kit('src/components/Toaster.tsx'))
  assert.equal(p.read('src/assets/main.css'), kit('src/assets/main.css'))
  assert.equal(p.read('tailwind.config.ts'), kit('tailwind.config.ts'))
  assert.match(p.read('src/main.tsx'), /import App from '.\/App.tsx'\nimport '.\/assets\/main.css'\n/)
  assert.equal(result.install, 'yarn add tailwindcss lucide-react @tailwindcss/vite')
  assert.match(result.todo.join(), /index\.css/)
})

test('running it again asks nothing and changes nothing', (t) => {
  const p = project(t, { ...empty, 'package.json': pkg({ vite: '8', tailwindcss: '4', 'lucide-react': '1', '@tailwindcss/vite': '4' }), 'vite.config.ts': "'@tailwindcss/vite'" })
  p.init()
  const again = p.init()
  assert.equal(again.status, 'done')
  assert.deepEqual([again.created, again.updated, again.skipped], [[], [], []])
  assert.equal(again.unchanged, 25)
})

test('a dry run writes nothing, with or without own code', (t) => {
  for (const files of [empty, filled]) {
    const p = project(t, files)
    const result = p.init(' --dry-run ')
    assert.equal(result.status, 'dry-run')
    assert.ok(result.created.length > 20)
    assert.equal(p.has('src/lib'), false)
    assert.equal(p.read('src/main.tsx'), files['src/main.tsx'])
  }
})

test('asks before it writes anything into a project that is not empty', (t) => {
  const p = project(t, filled)
  for (const args of [[], ['--continue'], ['--ui', 'merge', '--config', 'replace']]) {
    const result = p.init(...args)
    assert.equal(result.status, 'questions')
    assert.equal(p.has('src/lib'), false)
    for (const [file, content] of Object.entries(filled)) {
      if (typeof content === 'string') assert.equal(p.read(file), content)
    }
  }
  const result = p.init()
  assert.deepEqual(ids(result), ['continue', 'ui', 'config'])
  assert.match(result.questions[0].question, /^The project is not empty .*Do you want me to continue\?$/)
})

test('asks before installing Tailwind', (t) => {
  const p = project(t, { ...empty, 'src/pages/Home.tsx': '' })
  assert.deepEqual(ids(p.init()), ['continue', 'tailwind'])
  assert.equal(p.has('src/assets'), false)
  const result = p.init('--continue --tailwind install')
  assert.equal(result.status, 'done')
  assert.match(result.install, /tailwindcss/)
})

test('ui separate: leaves the own folder alone, and the kit imports still resolve', (t) => {
  const p = project(t, { ...filled, 'src/components/Toaster.tsx': 'mine' })
  const result = p.init('--continue --ui separate --config keep')
  assert.equal(result.status, 'done')
  assert.equal(p.read('src/components/ui/button.tsx'), filled['src/components/ui/button.tsx'])
  assert.equal(p.read('src/components/Toaster.tsx'), 'mine')
  assert.equal(p.has('src/components/wtk/Button.tsx'), true)
  const toaster = p.read('src/components/wtk/Toaster.tsx')
  assert.match(toaster, /from "\.\/Toast"/)
  assert.match(toaster, /from "\.\.\/\.\.\/lib\/toast"/)
  assert.equal(p.read('tailwind.config.js'), filled['tailwind.config.js'])
  assert.equal(p.has('tailwind.config.ts'), false)
  // The next run finds the kit in its folder.
  assert.deepEqual(p.init('--dry-run').created, [])
})

test('ui merge: replaces only files with the same name', (t) => {
  const p = project(t, filled)
  const option = pick(p.init(), 'ui', 'Same folder')
  assert.match(option.description, /replaces button\.tsx, used in 1 file: src\/pages\/Home\.tsx/)
  const result = p.init('--continue --config keep', option.args)
  assert.deepEqual(result.deleted, ['src/components/ui/button.tsx'])
  assert.equal(p.read('src/components/ui/Button.tsx'), kit('src/components/UI/Button.tsx'))
  assert.equal(p.has('src/components/ui/dropdown.tsx'), true)
  assert.match(result.todo.join(), /Home\.tsx/)
})

test('ui erase: lists the files and needs a second yes', (t) => {
  const p = project(t, filled)
  const args = '--continue --config keep --ui erase'
  const first = p.init(args)
  assert.deepEqual(ids(first), ['erase'])
  assert.deepEqual(first.questions[0].files, ['src/components/ui/button.tsx', 'src/components/ui/dropdown.tsx'])
  assert.match(first.questions[0].question, /not in git.*Home\.tsx, src\/pages\/Menu\.tsx/)
  assert.equal(p.has('src/components/ui/dropdown.tsx'), true)
  const result = p.init(args, '--confirm-erase')
  assert.equal(result.status, 'done')
  assert.equal(p.has('src/components/ui/dropdown.tsx'), false)
  assert.equal(p.has('src/components/ui/Button.tsx'), true)
  assert.equal(p.has('src/pages/Menu.tsx'), true)
})

test('ui erase: says which files git could not bring back', (t) => {
  const p = project(t, filled)
  p.git('init')
  p.git('add', '.')
  p.git('commit', '-m', 'x')
  assert.match(p.init('--ui erase').questions.find((q) => q.id === 'erase').question, /It is committed to git/)
  p.write('src/components/ui/new.tsx', '')
  assert.match(p.init('--ui erase').questions.find((q) => q.id === 'erase').question, /Not committed.*new\.tsx/)
})

test('a UI folder that is a link is never erased', (t) => {
  const p = project(t, filled)
  const shared = project(t, { 'card.tsx': 'shared' })
  fs.rmSync(path.join(p.cwd, 'src/components/ui'), { recursive: true })
  fs.symlinkSync(shared.cwd, path.join(p.cwd, 'src/components/ui'))
  assert.equal(pick(p.init(), 'ui', 'Erase'), undefined)
  assert.equal(p.init('--continue --config keep --ui erase --confirm-erase').ok, false)
  assert.equal(shared.read('card.tsx'), 'shared')
})

test('config replace: uses the kit config in the own stylesheet', (t) => {
  const p = project(t, filled)
  const result = p.init('--continue --ui separate --config replace')
  assert.deepEqual(result.deleted, ['tailwind.config.js'])
  assert.equal(p.read('tailwind.config.ts'), kit('tailwind.config.ts'))
  assert.match(p.read('src/index.css'), /@config '\.\.\/tailwind\.config\.ts';/)
  assert.doesNotMatch(p.read('src/index.css'), /config\.js/)
})

test('keeps changed kit files, or replaces them', (t) => {
  const p = project(t, { ...filled, 'tailwind.config.js': 'x' })
  p.init('--continue --ui separate --config keep')
  p.write('src/components/wtk/Card.tsx', 'mine')
  assert.deepEqual(ids(p.init('--config keep')), ['continue', 'files'])
  assert.deepEqual(p.init('--continue --config keep --files keep').skipped, ['src/components/wtk/Card.tsx'])
  assert.equal(p.read('src/components/wtk/Card.tsx'), 'mine')
  p.init('--continue --config keep --files replace')
  assert.equal(p.read('src/components/wtk/Card.tsx'), kit('src/components/UI/Card.tsx'))
})

test('adds the tokens to a stylesheet that already loads Tailwind', (t) => {
  const p = project(t, {
    ...empty,
    'package.json': pkg({ vite: '8', tailwindcss: '4' }),
    'src/index.css': '@import "tailwindcss";\n@import "other.css";\n\n@theme {\n  --color-accent: red;\n}\n'
  })
  const result = p.init()
  assert.equal(p.has('src/assets/main.css'), false)
  assert.equal(p.read('src/main.tsx'), empty['src/main.tsx'])
  assert.match(
    p.read('src/index.css'),
    /^@import "tailwindcss";\n@import '\.\/assets\/theme\.css';\n@import "other\.css";\n@config '\.\.\/tailwind\.config\.ts';\n/
  )
  assert.match(result.notes.join(), /already defines --color-accent,/)
})

test('marks the files that use hooks in the Next.js App Router', (t) => {
  const p = project(t, {
    'package.json': pkg({ next: '16.0.0', tailwindcss: '^4.0.0' }),
    'app/layout.tsx': 'import "./globals.css";\n',
    'app/globals.css': '@import "tailwindcss";\n',
    'next.config.ts': "loaders: ['@tailwindcss/turbopack']"
  })
  const result = p.init()
  const marked = result.created.filter((f) => /\.tsx?$/.test(f) && p.read(f).startsWith("'use client'"))
  assert.deepEqual(marked, [
    'components/Toaster.tsx',
    'components/UI/Modal.tsx',
    'components/UI/Tabs.tsx',
    'lib/toast.ts'
  ])
  assert.match(p.read('app/globals.css'), /'\.\.\/assets\/theme\.css'/)
  assert.doesNotMatch(result.todo.join(), /postcss/)
})

test('picks the Tailwind package that fits the build tool', (t) => {
  const cases = [
    [{ next: '16.5.0' }, '@tailwindcss/turbopack'],
    [{ next: '15.0.0' }, '@tailwindcss/postcss postcss'],
    [{ vite: '8' }, '@tailwindcss/vite'],
    [{ vite: '7', '@react-router/dev': '7' }, '@tailwindcss/vite'],
    [{ vite: '8', '@tanstack/react-start': '1' }, '@tailwindcss/vite'],
    [{ astro: '7' }, '@tailwindcss/vite'],
    [{ vite: '8', 'electron-vite': '6', electron: '40' }, '@tailwindcss/vite'],
    [{ '@rsbuild/core': '2' }, '@rsbuild/plugin-tailwindcss'],
    [{ '@rspack/core': '2' }, '@tailwindcss/postcss postcss postcss-loader'],
    [{ webpack: '5' }, '@tailwindcss/webpack css-loader style-loader'],
    [{ parcel: '2' }, '@tailwindcss/postcss postcss'],
    [{ gatsby: '5' }, '@tailwindcss/postcss postcss gatsby-plugin-postcss'],
    [{ 'react-scripts': '5' }, '@tailwindcss/cli typescript@4 @types/react @types/react-dom'],
    [{}, '@tailwindcss/cli']
  ]
  for (const [deps, packages] of cases) {
    const result = project(t, { 'package.json': pkg(deps) }).init()
    assert.equal(result.install, `npm install tailwindcss lucide-react ${packages}`, JSON.stringify(deps))
  }
})

test('recognizes Tauri', (t) => {
  const p = project(t, { ...empty, 'src-tauri/tauri.conf.json': '{}', 'src/pages/Home.tsx': '' })
  const result = p.init()
  assert.equal(result.project.platform, 'Tauri')
  assert.match(result.questions[0].question, /React 19 with Vite in a Tauri app, no Tailwind CSS, 1 file of your own/)
})

test('stops when the project does not fit', (t) => {
  const error = (files, ...args) => project(t, files).init(...args).error
  assert.match(error({}), /No package\.json/)
  assert.match(error({ 'package.json': {} }), /react/)
  assert.match(error({ 'package.json': { workspaces: ['apps/*'] } }), /monorepo/)
  assert.match(error({ 'package.json': pkg({ expo: '1' }) }), /React Native/)
  assert.match(error({ 'package.json': pkg({ tailwindcss: '^3.4.0' }) }), /Tailwind CSS 3/)
  assert.match(error({ 'package.json': pkg() }, '--nope'), /Unknown argument/)
  assert.match(error({ 'package.json': pkg() }, '--ui'), /--ui needs one of/)
})
