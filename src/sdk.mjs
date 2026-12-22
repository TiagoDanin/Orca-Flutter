import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

// FVM looks for .fvmrc (current) or .fvm/fvm_config.json (legacy) in the project and its parents.
export function findFvmRoot(dir) {
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, '.fvmrc')) || existsSync(join(d, '.fvm', 'fvm_config.json'))) return d
    if (dirname(d) === d) return null
  }
}

export const SDK_MODES = ['auto', 'fvm', 'flutter']

// mode: `auto` uses FVM only when the project pins it, `fvm` always, `flutter` never (the sdkMode setting).
const useFvm = (dir, mode) => mode === 'fvm' || (mode !== 'flutter' && Boolean(dir && findFvmRoot(dir)))

// The flutterSdkPath setting as a command. It goes unquoted into cmd, PowerShell or sh, which read a quoted
// program differently, so a path any of them would split or expand is refused.
export function sdkExecutable(sdkPath, tool, platform = process.platform) {
  if (!sdkPath) return tool
  if (/[\s"'`$%&|<>^();{}]/.test(sdkPath)) throw new Error('The Flutter SDK path cannot have spaces or shell characters')
  const separator = platform === 'win32' ? '\\' : '/'
  const root = sdkPath.replace(/[\\/]+$/, '')
  return [root, 'bin', platform === 'win32' ? `${tool}.bat` : tool].join(separator)
}

// `fvm flutter` runs the SDK pinned by the project; otherwise the configured SDK path, or `flutter` from PATH.
export function flutterCommand(dir, mode = 'auto', sdkPath = '') {
  return useFvm(dir, mode) ? 'fvm flutter' : sdkExecutable(sdkPath, 'flutter')
}

// Same rule for `dart`, so build_runner, analyze and format run on the pinned SDK too.
export function dartCommand(dir, mode = 'auto', sdkPath = '') {
  return useFvm(dir, mode) ? 'fvm dart' : sdkExecutable(sdkPath, 'dart')
}
