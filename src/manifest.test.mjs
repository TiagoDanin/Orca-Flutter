import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DEVTOOLS_PAGES } from './worker/devtools/pages.mjs'
import activate from './worker/main.mjs'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

// Every source file of a folder of src, joined.
const sources = (folder, extension) =>
  readdirSync(new URL(folder, import.meta.url), { recursive: true })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => extension.test(file) && !/\.(test|check)\./.test(file))
    .map((file) => read(folder + file))
    .join('\n')

const panelSources = () => sources('./panel/', /\.tsx?$/)

// Loads the worker against a fake Orca and returns what it registered.
async function load() {
  const commands = []
  const panels = []
  const hooks = []
  const events = []
  const orca = {
    log() {},
    events: { on: (event) => events.push(event) },
    commands: { register: (id) => commands.push(id) },
    panels: { handle: (name) => panels.push(name), post() {} },
    hooks: { on: (event) => hooks.push(event) },
    storage: { get: async () => null, set: async () => {} },
    settings: { get: async () => undefined },
    host: { call: async () => ({}) }
  }
  const realSetInterval = globalThis.setInterval
  globalThis.setInterval = () => ({}) // the poll loop would keep the test process alive
  try {
    await activate(orca)
  } finally {
    globalThis.setInterval = realSetInterval
  }
  return { commands, panels, hooks, events }
}

test('the worker listens to every event the manifest declares', async () => {
  const { events } = await load()
  assert.deepEqual(events.sort(), manifest.contributes.events.map((e) => e.on).sort())
})

test('the capabilities cover the host calls the worker makes', () => {
  const kinds = manifest.capabilities.map((c) => c.kind)
  const source = sources('./worker/', /\.mjs$/)
  const needs = { 'notifications.show': 'notifications:show', 'terminal.sendText': 'terminal:send', 'terminal.read': 'terminal:read' }
  for (const [call, kind] of Object.entries(needs)) {
    assert.ok(source.includes(`'${call}'`), `the worker no longer calls ${call}`)
    assert.ok(kinds.includes(kind), `${call} needs ${kind}`)
  }
})

test('the worker registers exactly the commands the manifest declares', async () => {
  const { commands } = await load()
  const declared = manifest.contributes.commands.map((c) => c.id)
  assert.deepEqual([...commands].sort(), [...declared].sort())
})

test('keybindings and the status bar only name declared commands', () => {
  const declared = new Set(manifest.contributes.commands.map((c) => c.id))
  for (const k of manifest.contributes.keybindings) assert.ok(declared.has(k.command), k.command)
  for (const item of manifest.contributes.statusBarItems) if (item.command) assert.ok(declared.has(item.command), item.command)
})

test('chords are unique', () => {
  const keys = manifest.contributes.keybindings.map((k) => k.key)
  assert.equal(new Set(keys).size, keys.length)
})

test('the worker handles every hook the manifest declares', async () => {
  const { hooks } = await load()
  assert.deepEqual(hooks.sort(), manifest.contributes.hooks.map((h) => h.event).sort())
})

test('the panel only calls requests the worker handles', async () => {
  const { panels } = await load()
  const source = panelSources()
  const requested = [...source.matchAll(/(?:plugin\.request|ask)\('([^']+)'/g)].map((m) => m[1])
  assert.ok(requested.length > 20)
  for (const name of new Set(requested)) assert.ok(panels.includes(name), name)
})

test('every action id the panel triggers exists in the manifest', () => {
  const declared = new Set(manifest.contributes.commands.map((c) => c.id.replace('flutter.', '')))
  const ids = [
    ...panelSources().matchAll(/act\('([^']+)'\)/g),
    ...read('./panel/flutter-tools.tsx').matchAll(/\{ id: '([^']+)', title:/g)
  ].map((m) => m[1])
  assert.ok(ids.length > 20)
  for (const id of ids) assert.ok(declared.has(id), id)
})

test('the panel credits every author in git', (t) => {
  const log = spawnSync('git', ['log', '--no-merges', '--format=%an'], { encoding: 'utf8' })
  if (log.status !== 0) return t.skip('not a git checkout')
  const listed = /const CONTRIBUTORS = \[(.*)\]/.exec(panelSources())[1]
  for (const name of new Set(log.stdout.split('\n').filter(Boolean))) assert.ok(listed.includes(`'${name}'`), name)
})

test('the panel DevTools pages match the ones in the worker', () => {
  const ids = [...read('./panel/devtools.tsx').matchAll(/\{ id: '([a-z-]+)', title: '[^']+', icon: '[a-z-]+'/g)].map((m) => m[1])
  assert.deepEqual(ids, DEVTOOLS_PAGES.map((p) => p.id))
})
