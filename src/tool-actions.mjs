// Worker side of the panel's Tools tab. `context` gives the focused workspace and ways to run commands.
import { spawn } from 'node:child_process'
import { killTree } from './dtd.mjs'
import { FVM_ACTIONS, logCommand, parseFvm, parseOutdated, validEmulatorName, validSdkVersion } from './tools.mjs'
import { cdText } from './launch.mjs'

const MAX_LINES = 200

export function createToolActions({ orca, context, runIn, openTerminal, devices, selectedDevice }) {
  let log = null // { child, lines, device, errors }

  async function dependencies() {
    const { dir, flutter } = await context()
    // `flutter pub outdated` covers FVM and the SDK path through `flutter`.
    const { stdout } = await runIn(dir, `${flutter} pub outdated --json --show-all`)
    return { packages: parseOutdated(stdout) }
  }

  // `verb` is one of ours; the name goes into the command line.
  async function pubInTerminal(verb, name, title) {
    if (typeof name !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Invalid package name: ${name}`)
    const { ws, flutter, below } = await context()
    const text = `${below ? `${cdText(below)} && ` : ''}${flutter} pub ${verb} ${name}`
    await openTerminal(ws.id, title, text)
    return text
  }

  const upgradeDependency = (name, major) =>
    pubInTerminal(major ? 'upgrade --major-versions' : 'upgrade', name, `Flutter: Upgrade ${name}`)
  const removeDependency = (name) => pubInTerminal('remove', name, `Flutter: Remove ${name}`)

  async function fvm(withReleases) {
    const { dir } = await context()
    try {
      const list = await runIn(dir, 'fvm api list --compress --skip-size-calculation')
      const releases = withReleases ? await runIn(dir, 'fvm api releases --limit 30 --compress') : null
      return { available: true, ...parseFvm(list.stdout, releases?.stdout) }
    } catch {
      return { available: false, installed: [], releases: [] }
    }
  }

  // Runs in a terminal: `fvm use` and `install` may ask questions.
  async function fvmAction(action, version) {
    if (!FVM_ACTIONS.includes(action)) throw new Error(`Unknown FVM action: ${action}`)
    if (!validSdkVersion(version)) throw new Error(`Invalid Flutter version: ${version}`)
    const { ws, below } = await context()
    const text = `${below ? `${cdText(below)} && ` : ''}fvm ${action} ${version}`
    await openTerminal(ws.id, `FVM: ${action} ${version}`, text)
    return text
  }

  async function createEmulator(name) {
    if (!validEmulatorName(name)) throw new Error('Use letters, numbers, dot, dash or underscore in the emulator name')
    const { dir, flutter } = await context()
    try {
      await runIn(dir, `${flutter} emulators --create --name ${name}`, { timeout: 110_000 })
    } catch (error) {
      throw new Error(String(error.stdout || error.stderr || error.message).trim().slice(0, 300))
    }
    return `Created the emulator ${name}`
  }

  const logState = () => ({ running: Boolean(log?.child), device: log?.device ?? null, lines: log?.lines ?? [] })

  function stopLog() {
    if (log?.child) killTree(log.child.pid)
    if (log) log.child = null
    orca.panels.post('flutter.log', logState())
    return 'Log stopped'
  }

  async function startLog(errors) {
    const list = await devices()
    const device = list.find((d) => d.id === selectedDevice()?.id)
    if (!device) throw new Error('Select a connected device first')
    const [command, args] = logCommand(device, errors === true)
    stopLog()
    const child = spawn(command, args, { windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const current = { child, lines: [], device: device.name }
    log = current
    let buffer = ''
    let timer = null
    const publish = () => {
      clearTimeout(timer)
      timer = null
      if (log === current) orca.panels.post('flutter.log', logState())
    }
    const add = (chunk) => {
      buffer += chunk
      const parts = buffer.split(/\r?\n/)
      buffer = parts.pop().slice(-2000)
      current.lines = [...current.lines, ...parts.filter(Boolean).map((l) => l.slice(0, 500))].slice(-MAX_LINES)
      // One post per second stays within Orca's limit of 200 in 10 s.
      timer ??= setTimeout(publish, 1000)
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', add)
    }
    child.on('error', (error) => add(`${error.message}\n`))
    child.on('close', () => {
      current.child = null
      publish()
    })
    publish()
    return `Reading the log of ${device.name}`
  }

  const dispose = () => {
    if (log?.child) killTree(log.child.pid)
  }

  return { dependencies, upgradeDependency, removeDependency, fvm, fvmAction, createEmulator, startLog, stopLog, logState, dispose }
}
