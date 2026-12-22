// Opens the native projects of the workspace in Xcode and Android Studio.
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { promisify } from 'node:util'
import { jsonFrom, runIn } from '../core/processes.mjs'

const execFileAsync = promisify(execFile)

// Dart-Code flutter.openInXcode: the iOS workspace, else the macOS one.
export async function openInXcode(workspace) {
  if (process.platform !== 'darwin') throw new Error('Xcode is only available on macOS')
  const ws = await workspace.focused()
  const target = ['ios', 'macos'].map((p) => join(ws.path ?? '', p, 'Runner.xcworkspace')).find((p) => existsSync(p))
  if (!target) throw new Error('No ios/Runner.xcworkspace or macos/Runner.xcworkspace in this workspace')
  await execFileAsync('open', [target])
  return `Opened ${relative(ws.path, target)}`
}

// Dart-Code flutter.openInAndroidStudio, with the Android Studio `flutter config` knows about.
export async function openInAndroidStudio(workspace) {
  const ws = await workspace.focused()
  const android = join(ws.path ?? '', 'android')
  if (!existsSync(android)) throw new Error('No android folder in this workspace')
  const { stdout } = await runIn(ws.path, `${ws.flutter} config --machine`)
  const dir = jsonFrom(stdout)['android-studio-dir']
  if (typeof dir !== 'string') throw new Error('Android Studio not found. Run: flutter config --android-studio-dir <path>')
  if (process.platform === 'darwin') await execFileAsync('open', ['-a', dirname(dir), android])
  else {
    const studio = join(dir, 'bin', process.platform === 'win32' ? 'studio64.exe' : 'studio.sh')
    if (!existsSync(studio)) throw new Error(`Android Studio not found at ${studio}`)
    // The IDE runs until the user closes it, so start it detached instead of waiting for it to exit.
    const child = spawn(studio, [android], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  }
  return 'Opened android in Android Studio'
}
