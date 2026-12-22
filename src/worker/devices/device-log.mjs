// Streams the log of the selected device to the panel.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { killTree } from '../core/processes.mjs'

const MAX_LINES = 200

export function adbPath(env = process.env, platform = process.platform) {
  const tool = platform === 'win32' ? 'adb.exe' : 'adb'
  const sdk = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk')]
  return sdk.filter(Boolean).map((dir) => join(dir, 'platform-tools', tool)).find((path) => existsSync(path)) ?? 'adb'
}

// The command that streams a device's log, errors only for `errors`. Run without a shell.
export function logCommand(device, errors, platform = process.platform) {
  if (device.platformType === 'android') return [adbPath(), ['-s', device.id, 'logcat', '-v', 'time', '-T', '200', ...(errors ? ['*:E'] : [])]]
  if (device.platformType === 'ios' && platform === 'darwin') {
    return ['xcrun', ['simctl', 'spawn', device.id, 'log', 'stream', '--style', 'compact', '--level', errors ? 'default' : 'info', '--predicate', errors ? 'messageType == error OR messageType == fault' : 'process == "Runner"']]
  }
  throw new Error('Logs are available for Android devices and iOS simulators')
}

export function createDeviceLog({ orca, devices }) {
  let log = null // { child, lines, device }

  const state = () => ({ running: Boolean(log?.child), device: log?.device ?? null, lines: log?.lines ?? [] })

  function stop() {
    if (log?.child) killTree(log.child.pid)
    if (log) log.child = null
    orca.panels.post('flutter.log', state())
    return 'Log stopped'
  }

  async function start(errors) {
    const list = await devices.list()
    const device = list.find((d) => d.id === devices.selected()?.id)
    if (!device) throw new Error('Select a connected device first')
    const [command, args] = logCommand(device, errors === true)
    stop()
    const child = spawn(command, args, { windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const current = { child, lines: [], device: device.name }
    log = current
    let buffer = ''
    let timer = null
    const publish = () => {
      clearTimeout(timer)
      timer = null
      if (log === current) orca.panels.post('flutter.log', state())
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

  return { state, start, stop, dispose }
}
