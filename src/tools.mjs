// Parsers and commands for the panel's Tools tab: dependencies, FVM, emulators and device logs.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

// FVM and pub may print warnings around the JSON.
export function jsonFrom(stdout) {
  const start = stdout.indexOf('{')
  if (start < 0) throw new Error('No JSON in the command output')
  return JSON.parse(stdout.slice(start, stdout.lastIndexOf('}') + 1))
}

// `pub outdated --json --show-all`
export function parseOutdated(stdout) {
  const version = (v) => (typeof v?.version === 'string' ? v.version : null)
  return (jsonFrom(stdout).packages ?? [])
    .filter((p) => p.kind === 'direct' || p.kind === 'dev')
    .map((p) => ({
      name: String(p.package),
      kind: p.kind,
      current: version(p.current),
      upgradable: version(p.upgradable),
      latest: version(p.latest),
      discontinued: p.isDiscontinued === true
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
}

// Versions and channels are typed into a shell command.
export const validSdkVersion = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._@/+-]{0,60}$/.test(v)

export const FVM_ACTIONS = ['use', 'install', 'global', 'remove']

// `fvm api list` and `fvm api releases`
export function parseFvm(listOutput, releasesOutput) {
  const installed = (jsonFrom(listOutput).versions ?? []).map((v) => ({ name: String(v.name), flutter: v.flutterSdkVersion ?? null }))
  const releases = releasesOutput
    ? (jsonFrom(releasesOutput).versions ?? []).map((v) => ({ version: String(v.version), channel: String(v.channel) }))
    : []
  return { installed, releases: releases.filter((r) => validSdkVersion(r.version)) }
}

export const validEmulatorName = (name) => typeof name === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(name)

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
