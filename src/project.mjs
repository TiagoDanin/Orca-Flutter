// Which folder of the workspace is the Flutter app: monorepos keep it below the root.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { isFlutterPubspec } from './l10n.mjs'
import { expandVariables } from './launch.mjs'
import { isInside } from './run.mjs'

const SKIP = new Set(['node_modules', 'build', 'ios', 'android', 'macos', 'linux', 'windows', 'web'])

// Folders with a pubspec.yaml under `root`, up to 3 levels deep (Dart-Code projectSearchDepth is 5).
export function projectFolders(root, depth = 3) {
  const found = []
  const walk = (dir, level) => {
    if (existsSync(join(dir, 'pubspec.yaml'))) found.push(dir)
    if (level >= depth) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)) walk(join(dir, entry.name), level + 1)
    }
  }
  walk(root, 0)
  return found
}

export const isFlutterProject = (dir) => isFlutterPubspec(readFileSync(join(dir, 'pubspec.yaml'), 'utf8'))

const hasMain = (dir) => {
  try {
    return readdirSync(join(dir, 'lib')).some((file) => /^main.*\.dart$/.test(file))
  } catch {
    return false
  }
}

// The runnable apps as paths relative to the workspace ('.' is the root), the root first.
export function flutterApps(root) {
  const projects = projectFolders(root).filter(isFlutterProject)
  const apps = projects.filter(hasMain)
  return (apps.length ? apps : projects).map((dir) => relative(root, dir).replaceAll('\\', '/') || '.')
}

const within = (root, dir) => resolve(dir) === resolve(root) || isInside(root, dir)

function packageOf(root, file) {
  for (let dir = dirname(file); within(root, dir); dir = dirname(dir)) {
    if (existsSync(join(dir, 'pubspec.yaml'))) return dir
    if (dirname(dir) === dir) break
  }
  return null
}

// Where `flutter` runs for a launch configuration and the `-t` to pass it. The configuration's `cwd` wins,
// then the package holding its `program`, then the app picked in the panel, then the first one found.
export function appTarget(root, config, picked) {
  const program = config?.program ? expandVariables(config.program, root) : null
  if (config?.cwd) {
    const dir = resolve(root, expandVariables(config.cwd, root))
    if (!within(root, dir) || !existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`cwd is not a folder of this workspace: ${config.cwd}`)
    return { dir, program }
  }
  if (program && existsSync(resolve(root, program))) {
    const file = resolve(root, program)
    const dir = packageOf(root, file)
    if (dir) return { dir, program: relative(dir, file).replaceAll('\\', '/') }
  }
  const apps = flutterApps(root)
  return { dir: resolve(root, apps.includes(picked) ? picked : (apps[0] ?? '.')), program }
}
