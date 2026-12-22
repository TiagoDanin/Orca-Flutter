import { basename } from 'node:path'
import { runIn } from '../core/processes.mjs'
import { isFlutterProject, projectFolders } from './apps.mjs'

// Runs `flutter <args>` in every Flutter project of the workspace (Dart-Code flutter.packages.get.all and
// flutter.clean.all).
export async function runInAllProjects(workspace, args) {
  const ws = await workspace.focused()
  if (!ws.path) throw new Error('This needs a local workspace')
  const projects = projectFolders(ws.path).filter(isFlutterProject)
  if (projects.length === 0) throw new Error('No Flutter projects found in this workspace')
  const failed = []
  for (const dir of projects) {
    try {
      await runIn(dir, `${ws.flutter} ${args}`, { timeout: 300_000 })
    } catch {
      failed.push(basename(dir))
    }
  }
  const done = projects.length - failed.length
  if (failed.length) throw new Error(`flutter ${args} failed in: ${failed.join(', ')} (${done} ok)`)
  return `flutter ${args}: ${done} project${done === 1 ? '' : 's'}`
}
