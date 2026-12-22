// The focused Orca workspace: its folder, its SDK commands, and opening terminals and files in it.
import { isAbsolute, join } from 'node:path'
import { isInside, relativePath } from './paths.mjs'
import { dartCommand, flutterCommand, SDK_MODES } from './sdk.mjs'

// workspace.readContext answers null when no workspace is focused.
export function workspaceIdOf(ctx) {
  if (!ctx?.workspaceId) throw new Error('Focus a workspace first')
  return ctx.workspaceId
}

// The folder on this machine, or null for SSH and runtime workspaces.
const localPath = (ws) => (!ws?.hostId || ws.hostId === 'local' ? (ws?.path ?? null) : null)

export function createWorkspace(orca) {
  // The `flutter` and `dart` commands for a folder, following its FVM pin and the sdkMode and flutterSdkPath settings.
  async function sdkFor(dir) {
    const mode = await orca.settings.get('sdkMode')
    const path = await orca.settings.get('flutterSdkPath')
    const options = [SDK_MODES.includes(mode) ? mode : 'auto', typeof path === 'string' ? path.trim() : '']
    return { flutter: flutterCommand(dir, ...options), dart: dartCommand(dir, ...options) }
  }

  async function focused() {
    const id = workspaceIdOf(await orca.host.call('workspace.readContext', {}))
    const { workspaces } = await orca.host.call('workspace.list', {})
    // shortcut: FVM is detected only on this machine; SSH and runtime workspaces use plain `flutter`. Revisit with remote support.
    const path = localPath(workspaces.find((w) => w.id === id))
    return { id, path, ...(await sdkFor(path)) }
  }

  // With enter: false the command is typed but not run, so the user can finish it (e.g. the project name).
  async function openTerminal(workspaceId, title, text, { enter = true } = {}) {
    const params = { workspaceId, title }
    const { terminalId } = await orca.host.call('terminal.create', enter ? { ...params, command: text } : params)
    if (!enter) await orca.host.call('terminal.sendText', { terminalId, text, enter: false })
    await orca.host.call('terminal.focus', { terminalId })
    return terminalId
  }

  // Runs one SDK command in a new terminal. `tool` is `flutter` or `dart`.
  async function runCommand({ tool, title, args, enter }) {
    const ws = await focused()
    const text = `${ws[tool]} ${args}`
    await openTerminal(ws.id, title, text, { enter: enter !== false })
    return text
  }

  // The panel sends the path, so only files inside the focused workspace are opened.
  async function openFile(file) {
    const ws = await focused()
    if (!ws.path || typeof file !== 'string' || !isInside(ws.path, file)) {
      throw new Error('That file is not in the focused workspace')
    }
    const shown = relativePath(ws.path, file)
    // shortcut: the docs do not say whether editor.open takes an absolute or a workspace-relative path; try both.
    try {
      await orca.host.call('editor.open', { workspaceId: ws.id, path: file })
    } catch {
      await orca.host.call('editor.open', { workspaceId: ws.id, path: shown })
    }
    return `Opened ${shown}`
  }

  // The local file behind the path of a save event, or null in a remote workspace.
  async function absolutePath({ workspaceId, path }) {
    if (isAbsolute(path)) return path
    const { workspaces } = await orca.host.call('workspace.list', {})
    const root = localPath(workspaces.find((w) => w.id === workspaceId))
    return root ? join(root, path) : null
  }

  return { sdkFor, focused, openTerminal, runCommand, openFile, absolutePath }
}
