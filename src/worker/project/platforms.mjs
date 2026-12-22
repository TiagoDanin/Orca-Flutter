// What the selected app supports: its platforms ("Enable web for this project") and the DevTools extensions
// shipped by its packages.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { jsonFrom, runIn } from '../core/processes.mjs'
import { inFolder } from '../core/shell.mjs'

const PLATFORMS = ['android', 'ios', 'web', 'macos', 'linux', 'windows', 'fuchsia']

export const folderNames = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)

// Dart-Code device_manager.ts: "Enable <p> for this project" is offered for the platform types of the devices and
// emulators that the project does not support. `present` is the folder names of the project (android, web...).
export function enablablePlatforms(present, platformTypes) {
  const have = new Set(present)
  return [...new Set(platformTypes)].filter((p) => PLATFORMS.includes(p) && !have.has(p))
}

// A DevTools extension of a package lives in `extension/devtools/config.yaml` and has a `name:` key.
export function parseExtensionName(yaml) {
  const match = /^name:\s*["']?([A-Za-z0-9_-]+)["']?\s*$/m.exec(yaml)
  return match ? match[1] : null
}

// Package roots from `.dart_tool/package_config.json`. rootUri is relative to that file or a file: URI.
export function packageRoots(configJson, configDir) {
  const roots = []
  for (const pkg of JSON.parse(configJson).packages ?? []) {
    if (typeof pkg.rootUri !== 'string') continue
    try {
      roots.push(pkg.rootUri.startsWith('file:') ? fileURLToPath(pkg.rootUri) : resolve(configDir, decodeURI(pkg.rootUri)))
    } catch {
      // skip a malformed uri
    }
  }
  return roots
}

// The DevTools extensions of the app's packages. A pub workspace keeps one package_config.json at the root.
function devToolsExtensions(appDir, root) {
  const names = new Set()
  try {
    const dir = [appDir, root].map((p) => join(p, '.dart_tool')).find((p) => existsSync(join(p, 'package_config.json'))) ?? ''
    for (const pkg of packageRoots(readFileSync(join(dir, 'package_config.json'), 'utf8'), dir)) {
      try {
        const name = parseExtensionName(readFileSync(join(pkg, 'extension', 'devtools', 'config.yaml'), 'utf8'))
        if (name) names.add(name)
      } catch {
        // package without an extension
      }
    }
  } catch {
    // no package_config.json yet: pub get has not run
  }
  return [...names].sort()
}

export function createPlatforms({ workspace, app }) {
  async function info(platformTypes = []) {
    const { ws, dir } = await app.context()
    if (!dir || !existsSync(join(dir, 'pubspec.yaml'))) return { platforms: [], extensions: [] }
    return {
      platforms: enablablePlatforms(folderNames(dir), Array.isArray(platformTypes) ? platformTypes : []),
      extensions: devToolsExtensions(dir, ws.path)
    }
  }

  // Same steps as Dart-Code enablePlatformType: `flutter config --enable-<p>` if it is set to false,
  // then `flutter create --platforms <p> --empty .` in the project.
  async function enable(platform) {
    if (!PLATFORMS.includes(platform)) throw new Error(`Unknown platform: ${platform}`)
    const { ws, below } = await app.context()
    try {
      const { stdout } = await runIn(ws.path, `${ws.flutter} config --machine`)
      if (jsonFrom(stdout)[`enable-${platform}`] === false) await runIn(ws.path, `${ws.flutter} config --enable-${platform}`)
    } catch {
      // keep going: create will say if the platform is unavailable
    }
    const text = inFolder(below, `${ws.flutter} create --platforms ${platform} --empty .`)
    await workspace.openTerminal(ws.id, `Flutter: Enable ${platform}`, text)
    return text
  }

  return { info, enable }
}
