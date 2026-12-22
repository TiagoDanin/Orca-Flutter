import { exec, execFile, spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import {
  DEVTOOLS_PAGES,
  detectFailure,
  detectState,
  extractLinks,
  isInside,
  enablablePlatforms,
  packageRoots,
  parseExtensionName,
  PLATFORMS,
  parseAnalyze,
  parseDevices,
  parseEmulators,
  validDeviceId,
  waitForNewDevice
} from './run.mjs'
import { DEBUG_SESSION_ID, editorHandlers } from './editor.mjs'
import { createTestRunner } from './testing.mjs'
import { killStale, killTree, pageUrl, startTooling } from './dtd.mjs'
import { cancelInspect, toggle as toggleVm, vmWsUrl, widgetTree } from './vm.mjs'
import { createToolActions } from './tool-actions.mjs'
import { createEditorService } from './editor-service.mjs'
import { dartCommand, flutterCommand, SDK_MODES } from './sdk.mjs'
import { cdText, expandVariables, hasFlag, launchConfigurations as parseLaunchConfigurations, parseJsonc, pickFlags, runCommandText } from './launch.mjs'
import { saveConfiguration, toForm } from './launch-edit.mjs'
import { appTarget, flutterApps, isFlutterProject, projectFolders } from './project.mjs'
import { availableTargets, buildArgs } from './build.mjs'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

// The `orca` CLI opens a browser tab inside Orca (`orca tab create`). Where it lives depends on the install.
const ORCA_CLIS = [process.env.ORCA_CLI, '/Applications/Orca.app/Contents/Resources/bin/orca', 'orca'].filter(Boolean)

// Tab titles like the Dart-Code views: "Flutter DevTools: Inspector", extensions by name.
const pageTitle = (page) => {
  const known = DEVTOOLS_PAGES.find((p) => p.id === page)
  return `Flutter DevTools: ${known ? known.title.replace(/^Flutter /, '') : page.replace(/_ext$/, '')}`
}

// Pages DevTools can show without a running app (Dart-Code isStaticTool).
const STATIC_PAGES = ['deep-links']

// Runs the orca CLI (see ORCA_CLIS) and returns its stdout.
async function orcaCli(args) {
  let last
  for (const cli of ORCA_CLIS) {
    try {
      return (await execFileAsync(cli, args, { timeout: 20_000, windowsHide: true })).stdout
    } catch (error) {
      last = error
    }
  }
  throw last ?? new Error('orca CLI not found')
}

// A browser tab shows the page title, and DevTools pages have none (the tab would show the url). Waits for the
// page to load, then sets the title and keeps it when the page tries to change it.
async function titleTab(pageId, worktree, title) {
  const where = worktree ? ['--worktree', `path:${worktree}`] : []
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 750))
    const tabs = JSON.parse(await orcaCli(['tab', 'list', ...where, '--json'])).result?.tabs ?? []
    const tab = tabs.find((t) => t.browserPageId === pageId)
    if (!tab) return // closed meanwhile
    if (!tab.loaded) continue
    if (!tab.active) await orcaCli(['tab', 'switch', '--page', pageId, ...where])
    const expression = `(() => { const t = ${JSON.stringify(title)}; const set = () => { if (document.title !== t) document.title = t }; set(); new MutationObserver(set).observe(document.head, { childList: true, subtree: true, characterData: true }) })()`
    await orcaCli(['eval', '--expression', expression, ...where])
    return
  }
}

// `worktree` is the workspace folder: without it Orca uses the worktree of the calling process, which is not ours.
// `title` names the tab; it is set after the page loads, without making the caller wait.
export async function openOrcaTab(url, { split, worktree, title } = {}) {
  const args = ['tab', 'create', '--url', url, '--json', ...(split ? ['--split', split] : []), ...(worktree ? ['--worktree', `path:${worktree}`] : [])]
  let out
  try {
    out = await orcaCli(args)
  } catch (error) {
    throw new Error(`Could not open a tab in Orca (${error?.message ?? 'orca CLI not found'}). Open ${url} in a browser.`)
  }
  const id = JSON.parse(out).result?.browserPageId
  if (title && id) void titleTab(id, worktree, title).catch(() => {})
}

// Long-running sessions. All of them accept r, R and q in their terminal.
const RUN_KINDS = {
  run: { title: 'Flutter: Run', args: 'run', mode: 'debug' },
  runProfile: { title: 'Flutter: Run (Profile)', args: 'run --profile', mode: 'profile' },
  runRelease: { title: 'Flutter: Run (Release)', args: 'run --release', mode: 'release' },
  attach: { title: 'Flutter: Attach', args: 'attach', mode: 'debug' }
}

// The sdkMode setting: `auto` follows the project's FVM pin, `fvm` and `flutter` force one.
export async function sdkMode(orca) {
  const mode = await orca.settings.get('sdkMode')
  return SDK_MODES.includes(mode) ? mode : 'auto'
}

export async function sdkPath(orca) {
  const value = await orca.settings.get('flutterSdkPath')
  return typeof value === 'string' ? value.trim() : ''
}

// workspace.readContext answers null when no workspace is focused.
export function workspaceIdOf(ctx) {
  if (!ctx?.workspaceId) throw new Error('Focus a workspace first')
  return ctx.workspaceId
}

async function focusedWorkspace(orca) {
  const ctx = { workspaceId: workspaceIdOf(await orca.host.call('workspace.readContext', {})) }
  const { workspaces } = await orca.host.call('workspace.list', {})
  const ws = workspaces.find((w) => w.id === ctx.workspaceId)
  // shortcut: FVM is detected only on this machine; SSH and runtime workspaces use plain `flutter`. Revisit with remote support.
  const path = !ws?.hostId || ws.hostId === 'local' ? (ws?.path ?? null) : null
  const mode = await sdkMode(orca)
  const sdk = await sdkPath(orca)
  return { id: ctx.workspaceId, path, flutter: flutterCommand(path, mode, sdk), dart: dartCommand(path, mode, sdk) }
}

// With enter: false the command is typed but not run, so the user can finish it (e.g. the project name).
async function openTerminal(orca, workspaceId, title, text, { enter = true } = {}) {
  const params = { workspaceId, title }
  const { terminalId } = await orca.host.call('terminal.create', enter ? { ...params, command: text } : params)
  if (!enter) await orca.host.call('terminal.sendText', { terminalId, text, enter: false })
  await orca.host.call('terminal.focus', { terminalId })
  return terminalId
}

// The command is built only from constants (`flutter`, `fvm flutter`, `dart`, `fvm dart` and fixed arguments),
// so running it through the shell is safe. Used for quick commands whose output the worker reads.
function runHere(command, ws, { timeout = 60_000 } = {}) {
  if (!ws.path) throw new Error('This needs a local workspace')
  return execAsync(command, { cwd: ws.path, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
}

// One Flutter run per workspace, on a device shared by all of them. The snapshot describes the focused workspace.
// onChange fires whenever it may have changed, so the status bar and the panel can redraw.
export function createSession(orca, onChange) {
  let device = null // { id, name }
  const runs = new Map() // workspaceId -> { terminalId, workspaceId, state, links: { devTools?, vmService? } }
  let focusedId = null

  const snapshot = () => {
    const run = runs.get(focusedId)
    return {
      device,
      configuration,
      state: run?.state ?? 'idle',
      links: run?.links ?? {},
      session: run ? { title: run.title, device: run.device } : null
    }
  }
  const setRun = (workspaceId, next) => {
    if (next) runs.set(workspaceId, next)
    else runs.delete(workspaceId)
    onChange()
    void syncTooling()
  }
  const focus = (workspaceId) => {
    if (workspaceId === focusedId) return
    focusedId = workspaceId
    onChange()
  }
  let tooling = null // Promise of { client, dtd, baseUrl, root, workspaceId, stop }: DTD + DevTools server, started on first use
  let preview = null // { child, url } of `flutter widget-preview start`
  const lastKinds = new Map() // workspaceId -> run kind, for Rerun
  let configuration = null // name of the .vscode/launch.json entry Run appends args from
  let announced = '' // the debug session last sent to DTD, to send only changes
  let registeredVm = null

  // Orca can stop the worker without a chance to clean up, so the pids of what we started are kept and killed next time.
  const rememberPids = (pids) => orca.storage.set('pids', pids.filter(Boolean))

  async function init() {
    killStale(await orca.storage.get('pids'))
    await orca.storage.set('pids', [])
    const storedConfiguration = await orca.storage.get('configuration')
    // A name is only a pick: it is resolved against launch.json on every run, so edits apply.
    if (typeof storedConfiguration === 'string' && storedConfiguration !== '') configuration = storedConfiguration
    const stored = await orca.storage.get('device')
    // Storage is shared with the panel, so the stored id is input like any other.
    if (stored && validDeviceId(stored.id) && typeof stored.name === 'string') {
      device = { id: stored.id, name: stored.name }
    }
    focusedId = (await orca.host.call('workspace.readContext', {}))?.workspaceId ?? null
    onChange()
  }

  async function runCommand({ tool, title, args, enter }) {
    const ws = await focusedWorkspace(orca)
    const text = `${ws[tool]} ${args}`
    await openTerminal(orca, ws.id, title, text, { enter: enter !== false })
    return text
  }

  async function devices(target) {
    const ws = target ?? (await focusedWorkspace(orca))
    const { stdout } = await runHere(`${ws.flutter} devices --machine`, ws)
    return parseDevices(stdout)
  }

  // The Dart and Flutter entries of the workspace's .vscode/launch.json, with their preLaunchTask command.
  function launchList(ws) {
    if (!ws.path) return []
    const read = (file) => {
      try {
        return readFileSync(join(ws.path, '.vscode', file), 'utf8')
      } catch {
        return null
      }
    }
    try {
      return parseLaunchConfigurations(read('launch.json'), read('tasks.json'))
    } catch (error) {
      throw new Error(`Invalid .vscode/launch.json or tasks.json: ${error.message}`)
    }
  }

  async function configurations() {
    const ws = await focusedWorkspace(orca)
    const list = launchList(ws)
    const raw = list.length ? (parseJsonc(readFileSync(join(ws.path, '.vscode', 'launch.json'), 'utf8')).configurations ?? []) : []
    const form = (name) => toForm(raw.find((e) => e?.name === name && /^(dart|flutter)$/i.test(e.type)))
    return { configurations: list.map((c) => ({ ...c, form: form(c.name) })), selected: configuration, local: Boolean(ws.path) }
  }

  // Writes the panel's form to launch.json and selects it. `original` is the edited entry's name, null for a new one.
  async function editConfiguration(original, form) {
    const ws = await focusedWorkspace(orca)
    if (!ws.path) throw new Error('This needs a local workspace')
    const folder = join(ws.path, '.vscode')
    const file = join(folder, 'launch.json')
    // A repository could link these elsewhere, and the write would follow.
    for (const path of [folder, file]) {
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${path} is a symbolic link; edit it yourself`)
    }
    const text = existsSync(file) ? readFileSync(file, 'utf8') : null
    const next = saveConfiguration(text, typeof original === 'string' ? original : null, form)
    mkdirSync(folder, { recursive: true })
    writeFileSync(file, next)
    configuration = String(form.name).trim()
    await orca.storage.set('configuration', configuration)
    onChange()
    return `Saved ${configuration} to .vscode/launch.json`
  }

  async function selectConfiguration(name) {
    if (name === null) {
      configuration = null
      await orca.storage.set('configuration', '')
      onChange()
      return 'No configuration'
    }
    const found = launchList(await focusedWorkspace(orca)).find((c) => c.name === name)
    if (!found) throw new Error(`Launch configuration not found: ${name}`)
    configuration = found.name
    await orca.storage.set('configuration', configuration)
    onChange()
    // The task command comes from the repository and runs in the terminal, so show it at selection time.
    return `Configuration: ${configuration}${found.preCommand ? ` (runs \`${found.preCommand}\` before flutter run)` : ''}`
  }

  let choices = 0 // bumps on every device change, so a pending emulator watch knows it is outdated
  async function choose(next) {
    choices++
    device = next && { id: next.id, name: next.name }
    await orca.storage.set('device', device)
    onChange()
    void syncTooling()
    return `Device: ${device?.name ?? 'none'}`
  }

  async function selectDevice(id) {
    const found = (await devices()).find((d) => d.id === id)
    if (!found) throw new Error(`Device not found: ${id}`)
    return choose(found)
  }

  async function nextDevice() {
    const list = await devices()
    if (list.length === 0) throw new Error('No devices found. Start an emulator or connect a device.')
    const at = list.findIndex((d) => d.id === device?.id)
    return choose(list[(at + 1) % list.length])
  }

  async function emulators() {
    const ws = await focusedWorkspace(orca)
    const { stdout } = await runHere(`${ws.flutter} emulators`, ws)
    return parseEmulators(stdout)
  }

  async function launchEmulator(id) {
    if (!validDeviceId(id)) throw new Error(`Invalid emulator id: ${id}`)
    const ws = await focusedWorkspace(orca)
    const before = await devices(ws).catch(() => null)
    const text = await runCommand({ tool: 'flutter', title: 'Flutter: Launch Emulator', args: `emulators --launch ${id}` })
    // As in Dart-Code: drop the old device and pick the emulator once it shows up, so Run does not hit the old one.
    await choose(null)
    if (before) void selectNewDevice(ws, new Set(before.map((d) => d.id)))
    return text
  }

  async function selectNewDevice(ws, known) {
    const mine = choices
    const found = await waitForNewDevice(() => devices(ws), known, { stop: () => choices !== mine })
    if (!found) return
    await choose(found)
    orca.panels.post('flutter.workspace', {}) // the panel reloads its device list
  }

  const launching = new Set() // workspace ids
  // `show: false` leaves the focus where it is, for the Dart IDE editor, which draws the output itself.
  async function startRun(kindId = 'run', target, { show = true } = {}) {
    const ws = target ?? (await focusedWorkspace(orca))
    if (launching.has(ws.id)) throw new Error('A Flutter launch is already in progress.')
    launching.add(ws.id)
    try {
      return await launch(kindId, ws, show)
    } finally {
      launching.delete(ws.id)
    }
  }

  // A failed read or focus can mean a busy host, not a closed terminal.
  async function terminalGone(current) {
    try {
      const { terminals, truncated } = await orca.host.call('terminal.list', { workspaceId: current.workspaceId })
      return !truncated && !terminals.some((t) => t.id === current.terminalId)
    } catch {
      // Listing also fails once the workspace itself is removed.
      try {
        const { workspaces, truncated } = await orca.host.call('workspace.list', {})
        return !truncated && !workspaces.some((w) => w.id === current.workspaceId)
      } catch {
        return false
      }
    }
  }

  async function launch(kindId, ws, show) {
    const kind = RUN_KINDS[kindId]
    focus(ws.id)
    const current = runs.get(ws.id)
    if (current) {
      if (!show) return 'Already running'
      try {
        await orca.host.call('terminal.focus', { terminalId: current.terminalId })
        return 'Already running: showing its terminal'
      } catch (error) {
        if (!(await terminalGone(current)) || runs.get(ws.id) !== current) throw error
        setRun(ws.id, null)
      }
    }
    const app = await launchTarget(ws)
    const { chosen } = app
    // `flutter attach` has no --flavor.
    let args = kindId === 'attach' ? pickFlags(app.args, ['--flavor'], { drop: true }) : app.args
    if (app.program && !hasFlag(args, '-t', '--target')) args = [...args, '-t', app.program]
    const deviceId = chosen?.deviceId ?? device?.id
    if (chosen?.deviceId && !validDeviceId(chosen.deviceId)) throw new Error(`Invalid deviceId in launch.json: ${chosen.deviceId}`)
    const text = runCommandText(`${app.flutter} ${kind.args}`, args, chosen?.preCommand ?? null, deviceId, { env: app.env, dir: app.relative })
    const { terminalId } = await orca.host.call('terminal.create', { workspaceId: ws.id, title: kind.title, command: text })
    lastKinds.set(ws.id, kindId)
    // Record ownership before focus: a focus failure must not orphan a running command.
    const shownDevice = chosen?.deviceId ?? device?.name ?? null
    setRun(ws.id, { terminalId, workspaceId: ws.id, state: 'starting', links: {}, title: kind.title.replace('Flutter: ', ''), device: shownDevice, deviceId, mode: kind.mode, root: app.dir, workspace: ws.path })
    if (show) await orca.host.call('terminal.focus', { terminalId })
    return text
  }

  // The selected configuration applied to the workspace: the app folder, its `flutter`, arguments and variables.
  async function launchTarget(ws) {
    const chosen = configuration ? launchList(ws).find((c) => c.name === configuration) : null
    if (configuration && !chosen) orca.log(`Launch configuration not found: ${configuration}`)
    const expand = (value) => (ws.path ? expandVariables(value, ws.path) : value)
    const args = (chosen?.args ?? []).map(expand)
    const env = Object.fromEntries(Object.entries(chosen?.env ?? {}).map(([k, v]) => [k, expand(v)]))
    if (!ws.path) return { chosen, args, env, dir: ws.path, relative: '', program: chosen?.program ?? null, flutter: ws.flutter }
    const { dir, program } = appTarget(ws.path, chosen, (await pickedApps())[ws.id])
    const below = relative(ws.path, dir).replaceAll('\\', '/')
    const flutter = below ? flutterCommand(dir, await sdkMode(orca), await sdkPath(orca)) : ws.flutter
    return { chosen, args, env, dir, relative: below, program, flutter }
  }

  const pickedApps = async () => (await orca.storage.get('apps')) ?? {}

  async function apps() {
    const ws = await focusedWorkspace(orca)
    if (!ws.path) return { apps: [], selected: null }
    const list = flutterApps(ws.path)
    const picked = (await pickedApps())[ws.id]
    return { apps: list, selected: list.includes(picked) ? picked : (list[0] ?? null) }
  }

  async function selectApp(app) {
    const ws = await focusedWorkspace(orca)
    if (!ws.path || !flutterApps(ws.path).includes(app)) throw new Error(`Flutter app not found: ${app}`)
    await orca.storage.set('apps', { ...(await pickedApps()), [ws.id]: app })
    return `App: ${app}`
  }

  // The folder of the app picked in the panel (the workspace itself outside a monorepo).
  async function appDir(ws) {
    return ws.path ? appTarget(ws.path, null, (await pickedApps())[ws.id]).dir : null
  }

  async function buildTargets() {
    const dir = await appDir(await focusedWorkspace(orca))
    if (!dir) return { targets: [] }
    const folders = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    return { targets: availableTargets(folders).map(({ id, title }) => ({ id, title })) }
  }

  async function build(target, mode) {
    const ws = await focusedWorkspace(orca)
    const app = await launchTarget(ws)
    const [command, ...args] = buildArgs(target, mode, app.args, app.program)
    const text = runCommandText(`${app.flutter} ${command}`, args, app.chosen?.preCommand ?? null, null, { env: app.env, dir: app.relative })
    await openTerminal(orca, ws.id, `Flutter: Build ${target}`, text)
    return text
  }

  // Flutter reads single keys from its terminal (r reload, R restart, q quit, p debug paint, v DevTools...).
  async function focusedRun() {
    const ctx = await orca.host.call('workspace.readContext', {})
    return runs.get(ctx?.workspaceId)
  }

  async function send(current, text, state) {
    if (!current) throw new Error('Nothing is running in this workspace. Run the app first.')
    await orca.host.call('terminal.sendText', { terminalId: current.terminalId, text, enter: false })
    const latest = runs.get(current.workspaceId)
    if (state && latest?.terminalId === current.terminalId) setRun(current.workspaceId, { ...latest, state })
    return `Sent "${text}" to flutter run`
  }

  const sendKey = async (text, state) => send(await focusedRun(), text, state)

  // Bind the delayed save to the original debug terminal, not whichever run exists 700 ms later.
  function reloadForSave({ workspaceId, path }) {
    const run = runs.get(workspaceId)
    // Orca gives the path relative to the workspace. Remote workspaces have no local folder to check against.
    if (!run || run.mode !== 'debug' || (run.workspace && !isInside(run.workspace, resolve(run.workspace, path)))) return null
    return async () => {
      const latest = runs.get(workspaceId)
      // Flutter queues the key while it reloads, so only a build that is still starting is skipped.
      if (latest?.terminalId === run.terminalId && latest.state !== 'starting') await send(latest, 'r', 'reloading')
    }
  }

  // The run terminal of the focused workspace, for the Dart IDE console. Kept well under Orca's reply limit.
  async function consoleOutput() {
    const run = await focusedRun()
    if (!run) return { state: 'idle', lines: [] }
    const { lines } = await orca.host.call('terminal.read', { terminalId: run.terminalId, maxLines: 150 })
    return { state: run.state, lines: lines.map((line) => line.slice(0, 300)) }
  }

  // The local file behind the path of a save event, or null in a remote workspace.
  async function absolutePath({ workspaceId, path }) {
    if (isAbsolute(path)) return path
    const { workspaces } = await orca.host.call('workspace.list', {})
    const ws = workspaces.find((w) => w.id === workspaceId)
    return ws?.path && (!ws.hostId || ws.hostId === 'local') ? join(ws.path, path) : null
  }

  // `dart analyze` exits non-zero when it finds problems, but the report is still on stdout.
  async function analyze() {
    const ws = await focusedWorkspace(orca)
    let stdout
    try {
      ;({ stdout } = await runHere(`${ws.dart} analyze --format=machine`, ws, { timeout: 120_000 }))
    } catch (error) {
      if (typeof error.stdout !== 'string' || error.stdout === '') throw error
      stdout = error.stdout
    }
    const problems = parseAnalyze(stdout).map((p) => ({ ...p, display: relative(ws.path, p.file).replaceAll('\\', '/') }))
    return { problems }
  }

  // The panel sends the path, so only files inside the focused workspace are opened.
  async function openFile(file) {
    const ws = await focusedWorkspace(orca)
    if (!ws.path || typeof file !== 'string' || !isInside(ws.path, file)) {
      throw new Error('That file is not in the focused workspace')
    }
    const shown = relative(ws.path, file).replaceAll('\\', '/')
    // shortcut: the docs do not say whether editor.open takes an absolute or a workspace-relative path; try both.
    try {
      await orca.host.call('editor.open', { workspaceId: ws.id, path: file })
    } catch {
      await orca.host.call('editor.open', { workspaceId: ws.id, path: shown })
    }
    return `Opened ${shown}`
  }

  // Platforms the project lacks ("Enable web for this project") and DevTools extensions shipped by its packages.
  async function project(platformTypes = []) {
    const ws = await focusedWorkspace(orca)
    const app = await appDir(ws)
    if (!app || !existsSync(join(app, 'pubspec.yaml'))) return { platforms: [], extensions: [] }
    const present = readdirSync(app, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    const extensions = []
    try {
      // A pub workspace keeps one package_config.json at the root.
      const dir = [app, ws.path].map((p) => join(p, '.dart_tool')).find((p) => existsSync(join(p, 'package_config.json'))) ?? ''
      for (const root of packageRoots(readFileSync(join(dir, 'package_config.json'), 'utf8'), dir)) {
        try {
          const name = parseExtensionName(readFileSync(join(root, 'extension', 'devtools', 'config.yaml'), 'utf8'))
          if (name && !extensions.includes(name)) extensions.push(name)
        } catch {
          // package without an extension
        }
      }
    } catch {
      // no package_config.json yet: pub get has not run
    }
    return { platforms: enablablePlatforms(present, Array.isArray(platformTypes) ? platformTypes : []), extensions: extensions.sort() }
  }

  // Same steps as Dart-Code enablePlatformType: `flutter config --enable-<p>` if it is set to false,
  // then `flutter create --platforms <p> --empty .` in the project.
  async function enablePlatform(platform) {
    if (!PLATFORMS.includes(platform)) throw new Error(`Unknown platform: ${platform}`)
    const ws = await focusedWorkspace(orca)
    try {
      const { stdout } = await runHere(`${ws.flutter} config --machine`, ws)
      if (JSON.parse(stdout.slice(stdout.indexOf('{')))[`enable-${platform}`] === false) {
        await runHere(`${ws.flutter} config --enable-${platform}`, ws)
      }
    } catch {
      // keep going: create will say if the platform is unavailable
    }
    const below = ws.path ? relative(ws.path, await appDir(ws)).replaceAll('\\', '/') : ''
    const text = `${below ? `${cdText(below)} && ` : ''}${ws.flutter} create --platforms ${platform} --empty .`
    await openTerminal(orca, ws.id, `Flutter: Enable ${platform}`, text)
    return text
  }

  // The Editor service DevTools pages (editor sidebar, property editor) call, as in Dart-Code tooling_daemon.ts.
  const debugSessions = (workspaceId) => {
    const run = runs.get(workspaceId)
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
    const present = new Set(readdirSync(ws.path, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name))
    const hasProject = existsSync(join(ws.path, 'pubspec.yaml'))
    return (await devices()).map((d) => ({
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

  async function registerEditor(t, ws) {
    const { client } = t
    const handlers = editorHandlers({
      // Like Dart-Code, no id clears the selection.
      selectDevice: (id) => (id ? selectDevice(id) : choose(null)),
      enablePlatform,
      // The sidebar belongs to the workspace it was opened for, so it drives that run.
      sendKey: (key, state) => send(runs.get(ws.id), key, state),
      openFile,
      openDevToolsPage
    })
    await Promise.all([
      client.registerService('Editor', 'getDevices', async () => ({
        type: 'GetDevicesResult',
        devices: await editorDevices(ws),
        selectedDeviceId: device?.id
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
  async function ensureTooling() {
    const ws = await focusedWorkspace(orca)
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
      await rememberPids(t.pids)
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
    void syncTooling()
    return tooling
  }

  // Tells DTD about the selected device and the debug session, so the sidebar and DevTools follow them.
  async function syncTooling() {
    if (!tooling) return
    let t
    try {
      t = await tooling
    } catch {
      return
    }
    const state = JSON.stringify({ d: device?.id, s: debugSessions(t.workspaceId) })
    if (state === announced) return
    const before = announced ? JSON.parse(announced) : { s: [] }
    announced = state
    t.client.postEvent('deviceSelected', { deviceId: device?.id })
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
    const t = await ensureTooling()
    await openOrcaTab(pageUrl(t.baseUrl, 'editorSidebar', { ide: true }), { split: 'right', worktree: t.root, title: 'Flutter Sidebar' })
    return 'Opened the Flutter sidebar'
  }

  // `page` is a DevTools route: inspector, memory, ..., or <extension>_ext.
  async function openDevToolsPage({ page = 'inspector', debugSessionId, requiresDebugSession } = {}) {
    if (typeof page !== 'string' || !/^[A-Za-z0-9_-]+$/.test(page)) throw new Error(`Invalid DevTools page: ${String(page)}`)
    const t = await ensureTooling()
    const uri = runs.get(t.workspaceId)?.links.vmService
    const vm = STATIC_PAGES.includes(page) || !uri ? undefined : (vmWsUrl(uri) ?? undefined)
    if (requiresDebugSession && !vm) throw new Error('Run the app first')
    void debugSessionId
    await openOrcaTab(pageUrl(t.baseUrl, page, { vmServiceUri: vm }), { worktree: t.root, title: pageTitle(page) })
    return `Opened DevTools ${page}`
  }

  // Dart-Code widget_preview_server.ts: the preview is served by `flutter widget-preview start --machine --web-server`
  // wired to the same DTD and DevTools server, and shown in a view instead of Chrome.
  async function widgetPreview() {
    if (preview && preview.child.exitCode === null) {
      await openOrcaTab(preview.url, { worktree: preview.root, title: 'Flutter Widget Preview' })
      return 'Opened the widget preview'
    }
    const ws = await focusedWorkspace(orca)
    const t = await ensureTooling()
    const args = `widget-preview start --machine --web-server --dtd-url ${t.dtd.uri} --devtools-server-address ${t.baseUrl}`
    const child = spawn(`${ws.flutter} ${args}`, { cwd: ws.path, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    await rememberPids([...((await orca.storage.get('pids')) ?? []), child.pid])
    const url = await new Promise((resolve, reject) => {
      let buffer = ''
      const timer = setTimeout(() => reject(new Error('The widget preview did not start in 3 minutes')), 180_000)
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        let at
        while ((at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at).trim()
          buffer = buffer.slice(at + 1)
          try {
            for (const event of JSON.parse(line)) {
              if (event.event === 'widget_preview.started' && typeof event.params?.url === 'string') {
                clearTimeout(timer)
                resolve(event.params.url)
              }
            }
          } catch {
            // build output, not an event
          }
        }
      })
      child.on('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`flutter widget-preview exited with code ${code}`))
      })
    }).catch((error) => {
      killTree(child.pid)
      throw error
    })
    preview = { child, url, root: ws.path }
    await openOrcaTab(url, { worktree: ws.path, title: 'Flutter Widget Preview' })
    return 'Opened the widget preview'
  }

  // Flutter service extensions (repaint rainbow, slow animations...) have no key in `flutter run`, so they go
  // through the VM service like Dart-Code does.
  async function vm(name) {
    const uri = (await focusedRun())?.links.vmService
    if (!uri) throw new Error('Nothing is running. Run the app first.')
    if (name === 'cancelInspectWidget') {
      await cancelInspect(uri)
      return 'Widget inspection off'
    }
    return `${name}: ${await toggleVm(uri, name)}`
  }

  // Dart-Code dart.rerunLastDebugSession: stop the run (if any) and start the same kind again.
  async function rerun() {
    const ws = await focusedWorkspace(orca)
    const current = runs.get(ws.id)
    if (current) {
      await send(current, 'q')
      for (let i = 0; i < 20 && runs.has(ws.id); i++) {
        await new Promise((resolve) => setTimeout(resolve, 500))
        await tick()
      }
      if (runs.has(ws.id)) throw new Error('The run did not stop. Stop it and run again.')
    }
    return startRun(lastKinds.get(ws.id) ?? 'run', ws)
  }

  async function copyUri(what) {
    const value = what === 'dtd' ? (await ensureTooling()).dtd.uri : (await focusedRun())?.links.vmService
    if (!value) throw new Error(what === 'dtd' ? 'No DTD' : 'No VM service. Run the app first.')
    const tool = { darwin: ['pbcopy', []], win32: ['clip', []] }[process.platform] ?? ['xclip', ['-selection', 'clipboard']]
    await new Promise((resolve, reject) => {
      const child = spawn(tool[0], tool[1], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
      child.on('error', reject)
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${tool[0]} exited with ${code}`))))
      child.stdin.end(value)
    })
    return `Copied ${value}`
  }

  // Dart-Code flutter.packages.get.all and flutter.clean.all.
  async function allProjects(task) {
    const ws = await focusedWorkspace(orca)
    if (!ws.path) throw new Error('This needs a local workspace')
    const projects = projectFolders(ws.path).filter(isFlutterProject)
    if (projects.length === 0) throw new Error('No Flutter projects found in this workspace')
    const args = task === 'clean' ? 'clean' : 'pub get'
    const failed = []
    for (const dir of projects) {
      try {
        await execAsync(`${ws.flutter} ${args}`, { cwd: dir, timeout: 300_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
      } catch {
        failed.push(basename(dir))
      }
    }
    const done = projects.length - failed.length
    if (failed.length) throw new Error(`flutter ${args} failed in: ${failed.join(', ')} (${done} ok)`)
    return `flutter ${args}: ${done} project${done === 1 ? '' : 's'}`
  }

  // Dart-Code flutter.openInXcode: the iOS workspace, else the macOS one.
  async function openInXcode() {
    if (process.platform !== 'darwin') throw new Error('Xcode is only available on macOS')
    const ws = await focusedWorkspace(orca)
    const target = ['ios', 'macos'].map((p) => join(ws.path ?? '', p, 'Runner.xcworkspace')).find((p) => existsSync(p))
    if (!target) throw new Error('No ios/Runner.xcworkspace or macos/Runner.xcworkspace in this workspace')
    await execFileAsync('open', [target])
    return `Opened ${relative(ws.path, target)}`
  }

  // Dart-Code flutter.openInAndroidStudio, with the Android Studio `flutter config` knows about.
  async function openInAndroidStudio() {
    const ws = await focusedWorkspace(orca)
    const android = join(ws.path ?? '', 'android')
    if (!existsSync(android)) throw new Error('No android folder in this workspace')
    const { stdout } = await runHere(`${ws.flutter} config --machine`, ws)
    const dir = JSON.parse(stdout.slice(stdout.indexOf('{')))['android-studio-dir']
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

  // Tests run in the worker so the panel can show the tree; one run per workspace.
  const testRunner = createTestRunner({
    onUpdate: (workspaceId, state) => {
      if (workspaceId === focusedId) orca.panels.post('flutter.tests', state)
    }
  })

  async function testState() {
    const ws = await focusedWorkspace(orca)
    focus(ws.id)
    return testRunner.state(ws.id, await appDir(ws))
  }

  async function runTests({ onlyFailed = false, coverage = false, key = null } = {}) {
    const ws = await focusedWorkspace(orca)
    if (!ws.path) throw new Error('This needs a local workspace')
    focus(ws.id)
    const dir = await appDir(ws)
    const flutter = dir === ws.path ? ws.flutter : flutterCommand(dir, await sdkMode(orca), await sdkPath(orca))
    return testRunner.run(ws.id, { flutter, dir, onlyFailed: onlyFailed === true, coverage: coverage === true, key: typeof key === 'string' ? key : null })
  }

  async function openTest(key) {
    const ws = await focusedWorkspace(orca)
    const file = typeof key === 'string' ? testRunner.fileOf(ws.id, key, await appDir(ws)) : null
    if (!file) throw new Error('That test is no longer listed')
    return openFile(file)
  }

  async function cancelTests() {
    const ws = await focusedWorkspace(orca)
    testRunner.cancel(ws.id)
    return 'Tests cancelled'
  }

  // The focused workspace, its app folder and the `flutter` that folder uses.
  async function context() {
    const ws = await focusedWorkspace(orca)
    const dir = await appDir(ws)
    const flutter = !dir || dir === ws.path ? ws.flutter : flutterCommand(dir, await sdkMode(orca), await sdkPath(orca))
    return { ws, dir, flutter, below: dir ? relative(ws.path, dir).replaceAll('\\', '/') : '' }
  }

  const tools = createToolActions({
    orca,
    context,
    runIn: (dir, command, { timeout = 90_000 } = {}) => {
      if (!dir) throw new Error('This needs a local workspace')
      return execAsync(command, { cwd: dir, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
    },
    openTerminal: (workspaceId, title, text) => openTerminal(orca, workspaceId, title, text),
    devices,
    selectedDevice: () => device
  })

  const editor = createEditorService({ orca, context, focusedRun })

  let widgetLocations = new Map()
  async function widgets() {
    const run = await focusedRun()
    if (!run?.links.vmService) throw new Error('Run the app in debug mode first')
    const { items, locations } = await widgetTree(run.links.vmService, run.root ?? '')
    widgetLocations = locations
    return { items }
  }

  async function openWidget(key) {
    const at = widgetLocations.get(key)
    if (!at?.file.startsWith('file:')) throw new Error('That widget has no source in this workspace')
    return openFile(fileURLToPath(at.file))
  }

  function dispose() {
    tools.dispose()
    void editor.dispose()
    testRunner.dispose()
    if (preview) killTree(preview.child.pid)
    tooling?.then((t) => t.stop()).catch(() => {})
  }

  // shortcut: failures are told apart by their text, so an identical failure that stays in the 60 lines read is
  // notified once. Revisit if repeated identical failures should notify again.
  async function notifyFailure(title, failure) {
    if ((await orca.settings.get('notifyOnFailure')) === false) return
    await orca.host.call('notifications.show', { title: `Flutter: ${title} failed`, body: failure.slice(0, 200) }).catch((e) => orca.log(String(e?.message ?? e)))
  }

  async function poll(current) {
    const id = current.workspaceId
    let lines
    try {
      const output = await orca.host.call('terminal.read', { terminalId: current.terminalId, maxLines: 60 })
      lines = output.lines
    } catch {
      if ((await terminalGone(current)) && runs.get(id) === current) setRun(id, null)
      return
    }
    // A key press or a new run replaced it while the terminal was being read.
    if (runs.get(id) !== current) return
    const found = detectFailure(lines)
    const failure = found ?? current.failure
    const state = detectState(lines)
    const links = { ...current.links, ...extractLinks(lines) }
    if (state === 'idle') setRun(id, null)
    else if ((state && state !== current.state) || JSON.stringify(links) !== JSON.stringify(current.links)) {
      setRun(id, { ...current, state: state ?? current.state, links, failure })
    } else if (failure !== current.failure) runs.set(id, { ...current, failure })
    if (found && found !== current.failure) await notifyFailure(current.title, found)
  }

  const tick = () => Promise.all([...runs.values()].map(poll))

  return {
    init,
    snapshot,
    runCommand,
    devices,
    launchConfigurations: configurations,
    selectConfiguration,
    editConfiguration,
    apps,
    selectApp,
    buildTargets,
    build,
    testState,
    runTests,
    cancelTests,
    openTest,
    tools,
    editorHandlers: {
      ...editor.handlers,
      'editor.run': async () => ({ message: await startRun('run', undefined, { show: false }) }),
      'editor.console': consoleOutput
    },
    absolutePath,
    widgets,
    openWidget,
    selectDevice,
    nextDevice,
    emulators,
    launchEmulator,
    startRun,
    sendKey,
    reloadForSave,
    focus,
    analyze,
    openFile,
    project,
    enablePlatform,
    widgetPreview,
    openSidebar,
    openDevToolsPage,
    vm,
    rerun,
    copyUri,
    allProjects,
    openInXcode,
    openInAndroidStudio,
    dispose,
    tick
  }
}
