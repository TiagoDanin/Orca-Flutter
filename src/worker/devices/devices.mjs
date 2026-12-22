// The device every run uses, shared by all workspaces, and the emulators that can become one.
import { runIn } from '../core/processes.mjs'
import { parseDevices, parseEmulators, validDeviceId, validEmulatorName, waitForNewDevice } from './device-list.mjs'

export function createDevices({ orca, workspace, app, changed }) {
  let selected = null // { id, name }
  let choices = 0 // bumps on every device change, so a pending emulator watch knows it is outdated

  async function load() {
    const stored = await orca.storage.get('device')
    // Storage is shared with the panel, so the stored id is input like any other.
    if (stored && validDeviceId(stored.id) && typeof stored.name === 'string') {
      selected = { id: stored.id, name: stored.name }
    }
  }

  async function list(target) {
    const ws = target ?? (await workspace.focused())
    const { stdout } = await runIn(ws.path, `${ws.flutter} devices --machine`)
    return parseDevices(stdout)
  }

  async function choose(next) {
    choices++
    selected = next && { id: next.id, name: next.name }
    await orca.storage.set('device', selected)
    changed()
    return `Device: ${selected?.name ?? 'none'}`
  }

  async function select(id) {
    const found = (await list()).find((d) => d.id === id)
    if (!found) throw new Error(`Device not found: ${id}`)
    return choose(found)
  }

  async function next() {
    const all = await list()
    if (all.length === 0) throw new Error('No devices found. Start an emulator or connect a device.')
    const at = all.findIndex((d) => d.id === selected?.id)
    return choose(all[(at + 1) % all.length])
  }

  async function emulators() {
    const ws = await workspace.focused()
    const { stdout } = await runIn(ws.path, `${ws.flutter} emulators`)
    return parseEmulators(stdout)
  }

  async function launchEmulator(id) {
    if (!validDeviceId(id)) throw new Error(`Invalid emulator id: ${id}`)
    const ws = await workspace.focused()
    const before = await list(ws).catch(() => null)
    const text = await workspace.runCommand({ tool: 'flutter', title: 'Flutter: Launch Emulator', args: `emulators --launch ${id}` })
    // As in Dart-Code: drop the old device and pick the emulator once it shows up, so Run does not hit the old one.
    await choose(null)
    if (before) void selectNewDevice(ws, new Set(before.map((d) => d.id)))
    return text
  }

  async function selectNewDevice(ws, known) {
    const mine = choices
    const found = await waitForNewDevice(() => list(ws), known, { stop: () => choices !== mine })
    if (!found) return
    await choose(found)
    orca.panels.post('flutter.workspace', {}) // the panel reloads its device list
  }

  async function createEmulator(name) {
    if (!validEmulatorName(name)) throw new Error('Use letters, numbers, dot, dash or underscore in the emulator name')
    const { dir, flutter } = await app.context()
    try {
      await runIn(dir, `${flutter} emulators --create --name ${name}`, { timeout: 110_000 })
    } catch (error) {
      throw new Error(String(error.stdout || error.stderr || error.message).trim().slice(0, 300))
    }
    return `Created the emulator ${name}`
  }

  return { load, list, select, clear: () => choose(null), next, emulators, launchEmulator, createEmulator, selected: () => selected }
}
