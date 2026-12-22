// `flutter build <target>` for the panel's Build section.
import { pickFlags, runCommandText } from '../core/shell.mjs'
import { folderNames } from './platforms.mjs'

// `folder` is the platform folder the project needs, `hosts` the systems that can build it.
export const BUILD_TARGETS = [
  { id: 'apk', title: 'Android APK', folder: 'android', flavor: true },
  { id: 'appbundle', title: 'Android App Bundle', folder: 'android', flavor: true },
  { id: 'ipa', title: 'iOS IPA', folder: 'ios', hosts: ['darwin'], flavor: true },
  { id: 'ios', title: 'iOS app', folder: 'ios', hosts: ['darwin'], flavor: true },
  { id: 'web', title: 'Web', folder: 'web' },
  { id: 'macos', title: 'macOS', folder: 'macos', hosts: ['darwin'], flavor: true },
  { id: 'windows', title: 'Windows', folder: 'windows', hosts: ['win32'] },
  { id: 'linux', title: 'Linux', folder: 'linux', hosts: ['linux'] }
]

export const BUILD_MODES = ['release', 'profile', 'debug']

// `folders` are the directory names of the app.
export const availableTargets = (folders, platform = process.platform) =>
  BUILD_TARGETS.filter((t) => folders.includes(t.folder) && (!t.hosts || t.hosts.includes(platform)))

// The arguments after `flutter`. From a launch configuration only what `build` also understands is kept:
// flags such as `--no-dds` belong to `run` and would fail it.
export function buildArgs(targetId, mode, configArgs = [], program = null) {
  const target = BUILD_TARGETS.find((t) => t.id === targetId)
  if (!target) throw new Error(`Unknown build target: ${targetId}`)
  if (!BUILD_MODES.includes(mode)) throw new Error(`Unknown build mode: ${mode}`)
  const flags = ['--dart-define', '--dart-define-from-file', '--build-name', '--build-number', '-t', '--target']
  const kept = pickFlags(configArgs, target.flavor ? [...flags, '--flavor'] : flags)
  const entry = program && !kept.some((a) => /^(-t|--target)(=|$)/.test(a)) ? ['-t', program] : []
  return ['build', target.id, `--${mode}`, ...kept, ...entry]
}

export function createBuilds({ workspace, app, configurations }) {
  async function targets() {
    const { dir } = await app.context()
    return { targets: dir ? availableTargets(folderNames(dir)).map(({ id, title }) => ({ id, title })) : [] }
  }

  async function run(target, mode) {
    const ws = await workspace.focused()
    const launch = await configurations.launchTarget(ws)
    const [command, ...args] = buildArgs(target, mode, launch.args, launch.program)
    const text = runCommandText(`${launch.flutter} ${command}`, args, launch.chosen?.preCommand ?? null, null, { env: launch.env, dir: launch.relative })
    await workspace.openTerminal(ws.id, `Flutter: Build ${target}`, text)
    return text
  }

  return { targets, run }
}
