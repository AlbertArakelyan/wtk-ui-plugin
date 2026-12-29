import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { listFiles } from './files.mjs'

const CONFIG_NAMES = ['ts', 'js', 'mjs', 'cjs'].map((ext) => `tailwind.config.${ext}`)
const BUILD_CONFIG =
  /^(vite(\.\w+)?|electron\.vite|astro|next|webpack(\.\w+)?|rspack|rsbuild|craco|app)\.config\.[cm]?[jt]s$|^gatsby-config\.|^\.?postcss(rc|\.config)/

// Checked in this order, because some of them are built on others further down.
const FRAMEWORKS = [
  ['next', 'Next.js'],
  ['@react-router/dev', 'React Router'],
  ['@remix-run/dev', 'Remix'],
  ['@tanstack/react-start', 'TanStack Start'],
  ['astro', 'Astro'],
  ['gatsby', 'Gatsby'],
  ['electron-vite', 'electron-vite'],
  ['react-scripts', 'Create React App'],
  ['@rsbuild/core', 'Rsbuild'],
  ['vite', 'Vite'],
  ['@rspack/core', 'Rspack'],
  ['parcel', 'Parcel'],
  ['webpack', 'webpack']
]

// What starter templates come with, without the source folder and the extension. A project that
// has only these files counts as empty.
const STARTER_FILES = new Set([
  'main', 'index', 'App', 'App.test', 'styles', 'style', 'reportWebVitals', 'setupTests',
  'app/layout', 'app/page', 'app/page.module', 'app/globals',
  'pages/_app', 'pages/_document', 'pages/index', 'pages/404', 'pages/api/hello',
  'styles/globals', 'styles/Home.module', 'styles/global',
  'root', 'routes', 'app', 'tailwind', 'routes/home', 'routes/_index', 'welcome/welcome',
  'entry.client', 'entry.server',
  'router', 'routeTree.gen', 'routes/__root', 'routes/index', 'routes/about',
  'components/Header', 'components/Footer', 'components/ThemeToggle',
  'components/Welcome', 'layouts/Layout',
  'main/index', 'preload/index', 'components/Versions', 'assets/main', 'assets/base'
])
const LONGEST_STARTER_FILE = 250

export class SetupError extends Error {}

export function detectProject(cwd) {
  const has = (file) => fs.existsSync(path.join(cwd, file))
  const read = (file) => fs.readFileSync(path.join(cwd, file), 'utf8')

  if (!has('package.json')) {
    throw new SetupError(
      `No package.json in ${cwd}. Run this from the root of a React project. To start a new one: npm create vite@latest`
    )
  }
  let pkg
  try {
    pkg = JSON.parse(read('package.json'))
  } catch {
    throw new SetupError('package.json is not valid JSON.')
  }

  const deps = { ...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies }
  if (!deps.react) {
    throw new SetupError(
      pkg.workspaces || has('pnpm-workspace.yaml')
        ? 'This is the root of a monorepo and does not depend on react. Run this in the folder of the React app.'
        : 'This project does not depend on react. WTK UI is only available for React so far.'
    )
  }
  if ((deps['react-native'] || deps.expo) && !deps['react-dom']) {
    throw new SetupError('This is a React Native project. WTK UI uses HTML and CSS, so it only works on the web.')
  }

  // The installed version, or the one in package.json, as [major, minor]. Null if neither says.
  const version = (name) => {
    if (!deps[name]) return null
    let text = deps[name]
    try {
      text = JSON.parse(read(`node_modules/${name}/package.json`)).version
    } catch {
      // not installed yet
    }
    const match = String(text).match(/(\d+)(?:\.(\d+))?/)
    return match && [Number(match[1]), Number(match[2] ?? 0)]
  }

  const tailwind = version('tailwindcss')?.[0] ?? null
  if (tailwind && tailwind < 4) {
    throw new SetupError(
      `This project uses Tailwind CSS ${tailwind}, and WTK UI needs version 4. Upgrade first (https://tailwindcss.com/docs/upgrade-guide), then run this again.`
    )
  }

  const [frameworkPackage, framework] = FRAMEWORKS.find(([name]) => deps[name]) ?? [null, null]
  const appRouter = framework === 'Next.js' && (has('src/app') || has('app'))
  const platform = has('src-tauri') || deps['@tauri-apps/api'] ? 'Tauri' : deps.electron ? 'Electron' : null

  let sourceDir = has('src') ? 'src/' : ''
  if (['React Router', 'Remix'].includes(framework) && has('app')) sourceDir = 'app/'
  if (framework === 'electron-vite' && has('src/renderer/src')) sourceDir = 'src/renderer/src/'

  const buildConfigs = fs
    .readdirSync(cwd)
    .filter((file) => BUILD_CONFIG.test(file))
    .map(read)
    .concat(JSON.stringify(pkg.postcss ?? {}))
    .join('\n')

  const project = {
    cwd, has, read, pkg, deps, framework, appRouter, platform, sourceDir, tailwind, buildConfigs,
    frameworkVersion: frameworkPackage && version(frameworkPackage),
    react: version('react')?.[0] ?? null,
    typescript: Boolean(deps.typescript),
    packageManager: detectPackageManager(cwd),
    config: CONFIG_NAMES.find(has)
  }
  project.ownFiles = findOwnFiles(project)
  return project
}

/** The source files that did not come with a starter template. */
function findOwnFiles({ cwd, sourceDir, read, config }) {
  const files = listFiles(cwd, (file) => /\.([cm]?[jt]sx?|css|s[ac]ss|less|mdx|astro)$/.test(file)).filter(
    (file) =>
      !/\.d\.ts$/.test(file) &&
      // Files in the root are build and lint configs, except for an App or index.
      (file.includes('/') || /^(app|index|main)\.[jt]sx?$/i.test(file))
  )
  const own = files.filter((file) => {
    const names = ['', 'src/', sourceDir].filter((base) => file.startsWith(base)).map((base) =>
      file.slice(base.length).replace(/\.[^./]+$/, '')
    )
    if (!names.some((name) => STARTER_FILES.has(name))) return true
    return !/\.gen\.|\.css$/.test(file) && read(file).split('\n').length > LONGEST_STARTER_FILE
  })
  return config ? [...own, config] : own
}

/** Looks for a lockfile here and in the folders above, for monorepos. */
function detectPackageManager(cwd) {
  const lockfiles = {
    'yarn.lock': 'yarn',
    'pnpm-lock.yaml': 'pnpm',
    'bun.lock': 'bun',
    'bun.lockb': 'bun',
    'package-lock.json': 'npm'
  }
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const lockfile = Object.keys(lockfiles).find((name) => fs.existsSync(path.join(dir, name)))
    if (lockfile) return lockfiles[lockfile]
    if (fs.existsSync(path.join(dir, '.git')) || dir === path.dirname(dir)) return 'npm'
  }
}

/** "React 19 with Vite in a Tauri app, Tailwind CSS 4" */
export function describe({ react, framework, platform, tailwind }) {
  return [
    `React${react ? ` ${react}` : ''}${framework ? ` with ${framework}` : ''}${platform ? ` in ${platform === 'Electron' ? 'an' : 'a'} ${platform} app` : ''}`,
    tailwind ? `Tailwind CSS ${tailwind}` : 'no Tailwind CSS'
  ].join(', ')
}

/** Files that git could not bring back. Null if the project is not in git. */
export function findUncommitted(cwd, target) {
  const git = spawnSync('git', ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', target], {
    cwd,
    encoding: 'utf8'
  })
  if (git.status !== 0) return null
  return git.stdout.split('\n').filter(Boolean).map((line) => line.slice(3))
}

/** The file where the app starts, which has to import the stylesheet. */
export function findEntry({ framework, sourceDir, has, read }) {
  for (const html of ['index.html', 'src/index.html', 'src/renderer/index.html']) {
    if (!has(html)) continue
    const script = read(html).match(/<script[^>]*\bsrc=["']([^"']+\.[jt]sx?)["']/)?.[1]
    const file = script && path.posix.join(path.posix.dirname(html), script)
    if (file && has(file)) return file
  }
  const names = {
    'Next.js': ['src/app/layout', 'app/layout', 'src/pages/_app', 'pages/_app'],
    'React Router': ['app/root'],
    Remix: ['app/root'],
    'TanStack Start': [`${sourceDir}routes/__root`],
    Gatsby: ['gatsby-browser'],
    Astro: []
  }[framework] ?? [`${sourceDir}main`, `${sourceDir}index`, 'src/main', 'src/index']
  return names.flatMap((name) => ['tsx', 'jsx', 'ts', 'js'].map((ext) => `${name}.${ext}`)).find(has)
}
