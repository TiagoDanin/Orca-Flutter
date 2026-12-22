// DevTools pages and the Flutter sidebar in Orca tabs, backed by a DTD and a DevTools server started on first use.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openOrcaTab } from '../core/orca-tabs.mjs'
import { folderNames } from '../project/platforms.mjs'
import { startTooling } from './dtd.mjs'
import { DEBUG_SESSION_ID, editorHandlers } from './editor-protocol.mjs'
import { pageTitle, pageUrl, STATIC_PAGES } from './pages.mjs'
import { vmWsUrl } from './vm-service.mjs'

export function createDevTools({ orca, workspace, devices, runs, platforms, pids }) {
  let tooling = null // Promise of { client, dtd, baseUrl, root, workspaceId, stop }
  let announced = '' // the device and debug session last sent to DTD, to send only changes
  let registeredVm = null

  // The Editor service DevTools pages (editor sidebar, property editor) call, as in Dart-Code tooling_daemon.ts.
  const debugSessions = (workspaceId) => {
    const run = runs.of(workspaceId)
    return run
      ? [
          {
            id: DEBUG_SESSION_ID,
            name: run.title,
            // DTD only accepts the websocket form (http://... gives "Connection failed").
            vmServiceUri: run.links.vmService ? (vmWsUrl(run.links.vmService) ?? undefined) : undefined,
            flutterMode: run.mode,
            flutterDeviceId: run.deviceId,
            debuggerType: 'Flutter',
            projectRootPath: run.root
          }
        ]
      : []
  }

  async function editorDevices(ws) {
    const present = new Set(folderNames(ws.path))
    const hasProject = existsSync(join(ws.path, 'pubspec.yaml'))
    return (await devices.list()).map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      platformType: d.platformType ?? undefined,
      category: { android: 'mobile', ios: 'mobile', web: 'web' }[d.platformType] ?? 'desktop',
      emulator: /^emulator-|simulator/i.test(d.id) || /gphone|sdk |simulator/i.test(d.name),
      ephemeral: false,
      supported: !hasProject || !d.platformType || present.has(d.platformType)
    }))
  }

  async function registerEditor({ client }, ws) {
    const handlers = editorHandlers({
      // Like Dart-Code, no id clears the selection.
      selectDevice: (id) => (id ? devices.select(id) : devices.clear()),
      enablePlatform: platforms.enable,
      // The sidebar belongs to the workspace it was opened for, so it drives that run.
      sendKey: (key, state) => runs.sendKeyTo(ws.id, key, state),
      openFile: workspace.openFile,
      openDevToolsPage: openPage
    })
    await Promise.all([
      client.registerService('Editor', 'getDevices', async () => ({
        type: 'GetDevicesResult',
        devices: await editorDevices(ws),
        selectedDeviceId: devices.selected()?.id
      })),
      client.registerService('Editor', 'getDebugSessions', () => ({ type: 'GetDebugSessionsResult', debugSessions: debugSessions(ws.id) })),
      // shortcut: Orca gives plugins no cursor events, so there is no active location for the property editor.
      client.registerService('Editor', 'getActiveLocation', () => ({ type: 'ActiveLocation', selections: [] })),
      ...['selectDevice', 'enablePlatformType', 'hotReload', 'hotRestart', 'navigateToCode'].map((method) =>
        client.registerService('Editor', method, handlers[method])
      ),
      client.registerService('Editor', 'openDevToolsPage', handlers.openDevToolsPage, { supportsForceExternal: true })
    ])
    // Lets DevTools find the project's packages and their DevTools extensions.
    await client.setWorkspaceRoots([pathToFileURL(ws.path).toString()])
  }

  // DTD and the DevTools server are tied to a workspace (its roots decide which extensions DevTools finds),
  // so a different focused workspace gets its own.
  async function ensure() {
    const ws = await workspace.focused()
    if (!ws.path) throw new Error('DevTools needs a local workspace')
    if (tooling) {
      const current = await tooling.catch(() => null)
      if (current?.root === ws.path && current.client.open) return current
      current?.stop()
      tooling = null
      announced = ''
      registeredVm = null
    }
    tooling = (async () => {
      const t = await startTooling({ dart: ws.dart, cwd: ws.path })
      await pids.set(t.pids)
      try {
        await registerEditor(t, ws)
      } catch (error) {
        t.stop()
        throw error
      }
      return { ...t, root: ws.path, workspaceId: ws.id }
    })().catch((error) => {
      tooling = null
      throw error
    })
    // A run may already be going in this workspace.
    void sync()
    return tooling
  }

  // Tells DTD about the selected device and the debug session, so the sidebar and DevTools follow them.
  async function sync() {
    if (!tooling) return
    let t
    try {
      t = await tooling
    } catch {
      return
    }
    const deviceId = devices.selected()?.id
    const state = JSON.stringify({ d: deviceId, s: debugSessions(t.workspaceId) })
    if (state === announced) return
    const before = announced ? JSON.parse(announced) : { s: [] }
    announced = state
    t.client.postEvent('deviceSelected', { deviceId })
    const [now] = debugSessions(t.workspaceId)
    const [was] = before.s
    if (now && !was) t.client.postEvent('debugSessionStarted', { debugSession: now })
    else if (now) t.client.postEvent('debugSessionChanged', { debugSession: now })
    else if (was) t.client.postEvent('debugSessionStopped', { debugSessionId: was.id })
    const vm = now?.vmServiceUri ?? null
    if (vm !== registeredVm) {
      const old = registeredVm
      registeredVm = vm
      if (old) await t.client.unregisterVmService(old).catch(() => {})
      if (vm) await t.client.registerVmService(vm, now.name).catch((e) => orca.log(String(e?.message ?? e)))
    }
  }

  async function openSidebar() {
    const t = await ensure()
    await openOrcaTab(pageUrl(t.baseUrl, 'editorSidebar', { ide: true }), { split: 'right', worktree: t.root, title: 'Flutter Sidebar' })
    return 'Opened the Flutter sidebar'
  }

  // `page` is a DevTools route: inspector, memory, ..., or <extension>_ext.
  async function openPage({ page = 'inspector', requiresDebugSession } = {}) {
    if (typeof page !== 'string' || !/^[A-Za-z0-9_-]+$/.test(page)) throw new Error(`Invalid DevTools page: ${String(page)}`)
    const t = await ensure()
    const uri = runs.of(t.workspaceId)?.links.vmService
    const vm = STATIC_PAGES.includes(page) || !uri ? undefined : (vmWsUrl(uri) ?? undefined)
    if (requiresDebugSession && !vm) throw new Error('Run the app first')
    await openOrcaTab(pageUrl(t.baseUrl, page, { vmServiceUri: vm }), { worktree: t.root, title: pageTitle(page) })
    return `Opened DevTools ${page}`
  }

  function dispose() {
    tooling?.then((t) => t.stop()).catch(() => {})
  }

  return { ensure, sync, openSidebar, openPage, dispose }
}
