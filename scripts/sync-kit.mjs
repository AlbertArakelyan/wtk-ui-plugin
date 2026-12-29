#!/usr/bin/env node
// For maintainers: copies the kit from the wtk-ui repo, where it is developed, into this plugin.
//
// node scripts/sync-kit.mjs [--from ../wtk-ui] [--check]
//
// --check changes nothing and exits with 1 if the two differ.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fromFlag = process.argv.indexOf('--from')
const repo =
  fromFlag === -1
    ? path.resolve(PLUGIN_ROOT, '../wtk-ui')
    : path.resolve(process.argv[fromFlag + 1] ?? '')
const source = path.join(repo, 'kit/react')
const target = path.join(PLUGIN_ROOT, 'kit/react')

if (!fs.existsSync(path.join(source, 'src/components/UI'))) {
  console.error(`No kit in ${source}. Pass the wtk-ui repo with --from <dir>.`)
  process.exit(1)
}

const read = (root) =>
  new Map(
    fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .map((file) => [path.relative(root, file), fs.readFileSync(file, 'utf8')])
  )

const [wanted, current] = [read(source), read(target)]
const changes = [
  ...[...wanted].filter(([file, text]) => current.get(file) !== text).map(([file]) => `copy ${file}`),
  ...[...current.keys()].filter((file) => !wanted.has(file)).map((file) => `delete ${file}`)
]

if (!changes.length) {
  console.log('The kit is up to date.')
} else if (process.argv.includes('--check')) {
  console.log(['The kit differs from wtk-ui:', ...changes].join('\n  '))
  process.exit(1)
} else {
  fs.rmSync(target, { recursive: true })
  fs.cpSync(source, target, { recursive: true })
  console.log(['Updated the kit:', ...changes].join('\n  '))
  console.log('Raise the version in .claude-plugin/plugin.json, so people get the update.')
}
