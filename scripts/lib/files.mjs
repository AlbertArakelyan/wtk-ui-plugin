import fs from 'node:fs'
import path from 'node:path'

const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'public', 'src-tauri', 'target'])
const CODE = /\.([cm]?[jt]sx?|mdx?|astro)$/

export const toPosix = (value) => value.split(path.sep).join('/')

/** All files under a folder that match, as paths from the project's root. */
export function listFiles(root, matches, dir = '') {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.')) return []
      return listFiles(root, matches, relative)
    }
    return matches(relative) ? [relative] : []
  })
}

/** Path to use in an import, like "./assets/main.css" or "../../tailwind.config.ts". */
export function importPath(fromFile, toFile) {
  const relative = path.posix.relative(path.posix.dirname(fromFile), toFile)
  return relative.startsWith('.') ? relative : `./${relative}`
}

const withoutExtension = (file) => file.replace(/\.[^./]+$/, '')

/** The name imports use, in lower case: Button.tsx, button.jsx and Button/index.ts all give "button". */
export const stemOf = (file) => withoutExtension(path.posix.basename(file)).toLowerCase()

/** The project's files outside `dir` that import something in it for which `isTarget` is true. */
export function findImporters(root, dir, bases, isTarget = () => true) {
  const folder = dir.toLowerCase()
  return listFiles(root, (file) => CODE.test(file)).filter((file) => {
    if (file.toLowerCase().startsWith(`${folder}/`)) return false
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    const specifiers = [...code.matchAll(/(?:from|import|require|import\()\s*\(?\s*['"]([^'"\n]+)['"]/g)]
    return specifiers.some(([, specifier]) => {
      const candidates = specifier.startsWith('.')
        ? [path.posix.join(path.posix.dirname(file), specifier)]
        // Aliases like @/components/ui/button, ~/components/ui/button or src/components/ui/button.
        : ['', ...bases].map((base) => path.posix.join(base, specifier.replace(/^[@~#]?\//, '')))
      return candidates.some((candidate) => {
        const target = candidate.toLowerCase()
        if (target === folder) return true
        if (!target.startsWith(`${folder}/`)) return false
        return isTarget(target.slice(folder.length + 1).split('/')[0].replace(/\.[cm]?[jt]sx?$/, ''))
      })
    })
  })
}
