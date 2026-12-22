// The launch configuration picked in the panel: listing, editing and applying the entries of .vscode/launch.json.
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { relativePath } from '../core/paths.mjs'
import { appTarget } from '../project/apps.mjs'
import { saveConfiguration, toForm } from './launch-edit.mjs'
import { expandVariables, launchConfigurations, parseJsonc } from './launch-json.mjs'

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
    return launchConfigurations(read('launch.json'), read('tasks.json'))
  } catch (error) {
    throw new Error(`Invalid .vscode/launch.json or tasks.json: ${error.message}`)
  }
}

export function createConfigurations({ orca, workspace, app, changed }) {
  let selected = null // name of the entry Run appends args from

  async function load() {
    const stored = await orca.storage.get('configuration')
    // A name is only a pick: it is resolved against launch.json on every run, so edits apply.
    if (typeof stored === 'string' && stored !== '') selected = stored
  }

  async function choose(name) {
    selected = name
    await orca.storage.set('configuration', name ?? '')
    changed()
  }

  async function list() {
    const ws = await workspace.focused()
    const found = launchList(ws)
    const raw = found.length ? (parseJsonc(readFileSync(join(ws.path, '.vscode', 'launch.json'), 'utf8')).configurations ?? []) : []
    const form = (name) => toForm(raw.find((e) => e?.name === name && /^(dart|flutter)$/i.test(e.type)))
    return { configurations: found.map((c) => ({ ...c, form: form(c.name) })), selected, local: Boolean(ws.path) }
  }

  async function select(name) {
    if (name === null) {
      await choose(null)
      return 'No configuration'
    }
    const found = launchList(await workspace.focused()).find((c) => c.name === name)
    if (!found) throw new Error(`Launch configuration not found: ${name}`)
    await choose(found.name)
    // The task command comes from the repository and runs in the terminal, so show it at selection time.
    return `Configuration: ${found.name}${found.preCommand ? ` (runs \`${found.preCommand}\` before flutter run)` : ''}`
  }

  // Writes the panel's form to launch.json and selects it. `original` is the edited entry's name, null for a new one.
  async function save(original, form) {
    const ws = await workspace.focused()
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
    await choose(String(form.name).trim())
    return `Saved ${selected} to .vscode/launch.json`
  }

  // The selected configuration applied to the workspace: the app folder, its `flutter`, arguments and variables.
  async function launchTarget(ws) {
    const chosen = selected ? launchList(ws).find((c) => c.name === selected) : null
    if (selected && !chosen) orca.log(`Launch configuration not found: ${selected}`)
    const expand = (value) => (ws.path ? expandVariables(value, ws.path) : value)
    const args = (chosen?.args ?? []).map(expand)
    const env = Object.fromEntries(Object.entries(chosen?.env ?? {}).map(([k, v]) => [k, expand(v)]))
    if (!ws.path) return { chosen, args, env, dir: ws.path, relative: '', program: chosen?.program ?? null, flutter: ws.flutter }
    const { dir, program } = appTarget(ws.path, chosen, await app.picked(ws))
    const below = relativePath(ws.path, dir)
    const { flutter } = below ? await workspace.sdkFor(dir) : ws
    return { chosen, args, env, dir, relative: below, program, flutter }
  }

  return { load, list, select, save, launchTarget, selected: () => selected }
}
