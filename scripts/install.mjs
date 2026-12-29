#!/usr/bin/env node
// Installs the init command for agents that don't load Claude Code plugins.
//
// node scripts/install.mjs --target codex      writes ~/.agents/skills/wtk-ui-init/SKILL.md
// node scripts/install.mjs --target opencode   writes ~/.config/opencode/commands/wtk-ui-init.md

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const targets = {
  codex: {
    source: 'adapters/codex/wtk-ui-init/SKILL.md',
    destination: '.agents/skills/wtk-ui-init/SKILL.md',
    usage: 'In Codex, ask "set up WTK UI", or pick the skill from /skills.'
  },
  opencode: {
    source: 'adapters/opencode/wtk-ui-init.md',
    destination: '.config/opencode/commands/wtk-ui-init.md',
    usage: 'In OpenCode, run /wtk-ui-init'
  }
}

const flag = process.argv.indexOf('--target')
const target = flag === -1 ? undefined : targets[process.argv[flag + 1]]
if (!target) {
  console.error(`Usage: node scripts/install.mjs --target ${Object.keys(targets).join('|')}`)
  process.exit(1)
}

const destination = path.join(os.homedir(), target.destination)
const content = fs
  .readFileSync(path.join(PLUGIN_ROOT, target.source), 'utf8')
  .replaceAll('{{PLUGIN_ROOT}}', PLUGIN_ROOT)

fs.mkdirSync(path.dirname(destination), { recursive: true })
fs.writeFileSync(destination, content)
console.log(`Installed ${destination}`)
console.log(target.usage)
