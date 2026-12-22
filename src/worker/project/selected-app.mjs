// The Flutter app the panel works on: the one picked in a monorepo, or the workspace itself.
import { relativePath } from '../core/paths.mjs'
import { appTarget, flutterApps } from './apps.mjs'

export function createSelectedApp({ orca, workspace }) {
  const picks = async () => (await orca.storage.get('apps')) ?? {} // workspaceId -> relative folder
  const picked = async (ws) => (await picks())[ws.id]

  async function list() {
    const ws = await workspace.focused()
    if (!ws.path) return { apps: [], selected: null }
    const apps = flutterApps(ws.path)
    const current = await picked(ws)
    return { apps, selected: apps.includes(current) ? current : (apps[0] ?? null) }
  }

  async function select(app) {
    const ws = await workspace.focused()
    if (!ws.path || !flutterApps(ws.path).includes(app)) throw new Error(`Flutter app not found: ${app}`)
    await orca.storage.set('apps', { ...(await picks()), [ws.id]: app })
    return `App: ${app}`
  }

  // The focused workspace, its app folder (null when remote), that folder below the workspace, and its `flutter`.
  async function context() {
    const ws = await workspace.focused()
    if (!ws.path) return { ws, dir: null, below: '', flutter: ws.flutter }
    const { dir } = appTarget(ws.path, null, await picked(ws))
    const { flutter } = dir === ws.path ? ws : await workspace.sdkFor(dir)
    return { ws, dir, below: relativePath(ws.path, dir), flutter }
  }

  return { picked, list, select, context }
}
