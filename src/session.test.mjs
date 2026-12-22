import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { createSession } from './session.mjs'

function fixture() {
  const created = []
  const host = {
    'workspace.readContext': () => ({ workspaceId: 'A' }),
    'workspace.list': () => ({ workspaces: [{ id: 'A', path: process.cwd() }] }),
    'terminal.create': () => {
      const terminalId = String(created.length + 1)
      created.push(terminalId)
      return { terminalId }
    },
    'terminal.focus': () => ({}),
    'terminal.list': () => ({ terminals: created.map((id) => ({ id })), truncated: false }),
    'terminal.read': () => ({ lines: ['Flutter run key commands.'] })
  }
  host['notifications.show'] = () => ({})
  const orca = { host: { call: async (method, params) => host[method](params) }, settings: { get: async () => 'path' }, storage: { get: async () => null, set: async () => {} }, log: () => {} }
  return { session: createSession(orca, () => {}), host, created }
}

const unavailable = () => { throw new Error('host busy') }

test('overlapping launches create one terminal and a failed launch releases the guard', async () => {
  const { session, host, created } = fixture()
  const create = host['terminal.create']
  host['terminal.create'] = unavailable
  await assert.rejects(session.startRun(), /host busy/)
  host['terminal.create'] = create
  const first = session.startRun()
  await assert.rejects(session.startRun(), /already in progress/)
  await first
  assert.equal(created.length, 1)
})

test('focus failure after creation does not orphan a run or allow a duplicate', async () => {
  const { session, host, created } = fixture()
  host['terminal.focus'] = unavailable
  await assert.rejects(session.startRun(), /host busy/)
  await assert.rejects(session.startRun(), /host busy/)
  assert.equal(created.length, 1)
})

test('a failed launch allows a new run even when the shell is still open', async () => {
  for (const error of ['Failed to build iOS app', 'Error: Gradle task assembleDebug failed with exit code 1', 'Error launching application on Pixel.', 'Failed to compile application.']) {
    const { session, host, created } = fixture()
    await session.startRun()
    host['terminal.read'] = () => ({ lines: ['Launching lib/main.dart', error] })
    await session.tick()
    assert.equal(session.snapshot().state, 'idle', error)
    await session.startRun()
    assert.equal(created.length, 2)
  }
})

test('only a complete list confirming closure ends a run on read failure', async () => {
  const { session, host } = fixture()
  await session.startRun()
  await session.tick()
  host['terminal.read'] = unavailable
  for (const list of [host['terminal.list'], unavailable, () => ({ terminals: [], truncated: true })]) {
    host['terminal.list'] = list
    await session.tick()
    assert.equal(session.snapshot().state, 'running')
  }
  host['terminal.list'] = () => ({ terminals: [], truncated: false })
  await session.tick()
  assert.equal(session.snapshot().state, 'idle')
})

test('each workspace has its own run, and keys and state follow the focused one', async () => {
  const { session, host, created } = fixture()
  const sent = []
  host['terminal.sendText'] = ({ terminalId, text }) => sent.push(terminalId + text)
  host['workspace.list'] = () => ({ workspaces: ['A', 'B'].map((id) => ({ id, path: process.cwd() })) })
  await session.startRun()
  host['workspace.readContext'] = () => ({ workspaceId: 'B' })
  session.focus('B')
  assert.equal(session.snapshot().state, 'idle')
  await assert.rejects(session.sendKey('q'), /Nothing is running/)
  await session.startRun('runProfile')
  assert.equal(created.length, 2)
  await session.sendKey('r')
  host['workspace.readContext'] = () => ({ workspaceId: 'A' })
  session.focus('A')
  assert.equal(session.snapshot().session.title, 'Run')
  await session.sendKey('R')
  assert.deepEqual(sent, ['2r', '1R'])
  host['terminal.read'] = ({ terminalId }) => ({ lines: [terminalId === '1' ? 'Application finished.' : 'Flutter run key commands.'] })
  await session.tick()
  assert.equal(session.snapshot().state, 'idle')
  session.focus('B')
  assert.equal(session.snapshot().state, 'running')
})

test('reload on save keeps working after a failed reload and in a remote workspace', async () => {
  const { session, host } = fixture()
  const sent = []
  host['terminal.sendText'] = ({ text }) => sent.push(text)
  host['workspace.list'] = () => ({ workspaces: [{ id: 'A', path: '/srv/app', hostId: 'ssh' }] })
  const save = { workspaceId: 'A', path: '/srv/app/lib/main.dart' }
  await session.startRun()
  await session.tick()
  await session.reloadForSave(save)()
  await session.reloadForSave(save)()
  host['terminal.read'] = () => ({ lines: ['Performing hot reload...', 'Try again after fixing the above error(s).'] })
  await session.tick()
  assert.equal(session.snapshot().state, 'running')
  await session.reloadForSave(save)()
  assert.deepEqual(sent, ['r', 'r', 'r'])
})

test('a failed desktop build on macOS or Linux ends the run', async () => {
  const { session, host } = fixture()
  await session.startRun()
  host['terminal.read'] = () => ({ lines: ['Building macOS application...', 'Build process failed'] })
  await session.tick()
  assert.equal(session.snapshot().state, 'idle')
})

test('a run in a removed workspace is dropped', async () => {
  const { session, host } = fixture()
  await session.startRun()
  host['terminal.read'] = unavailable
  host['terminal.list'] = unavailable
  host['workspace.list'] = () => ({ workspaces: [] })
  await session.tick()
  assert.equal(session.snapshot().state, 'idle')
})

test('reload on save checks workspace, file root, debug mode and the original terminal', async () => {
  const { session, host } = fixture()
  const sent = []
  host['terminal.sendText'] = (params) => sent.push(params)
  const save = { workspaceId: 'A', path: resolve('lib/main.dart') }
  await session.startRun()
  await session.tick()
  assert.equal(session.reloadForSave({ ...save, workspaceId: 'B' }), null)
  assert.equal(session.reloadForSave({ ...save, path: resolve('../other/main.dart') }), null)
  const reload = session.reloadForSave(save)
  await reload()
  assert.deepEqual(sent, [{ terminalId: '1', text: 'r', enter: false }])
  host['terminal.read'] = () => ({ lines: ['Application finished.'] })
  await session.tick()
  await session.startRun('runProfile')
  host['terminal.read'] = () => ({ lines: ['Flutter run key commands.'] })
  await session.tick()
  assert.equal(session.reloadForSave(save), null)
  await reload()
  assert.equal(sent.length, 1)
})

test('a save path relative to the workspace reloads and resolves to the local file', async () => {
  const { session } = fixture()
  await session.startRun()
  await session.tick()
  assert.ok(session.reloadForSave({ workspaceId: 'A', path: 'lib/main.dart' }))
  assert.equal(session.reloadForSave({ workspaceId: 'A', path: '../other/main.dart' }), null)
  assert.equal(await session.absolutePath({ workspaceId: 'A', path: 'lib/main.dart' }), resolve('lib/main.dart'))
})

test('the Dart IDE runs without taking the focus and reads the run terminal', async () => {
  const { session, host } = fixture()
  host['terminal.focus'] = () => assert.fail('focused the terminal')
  assert.deepEqual(await session.editorHandlers['editor.console'](), { state: 'idle', lines: [] })
  await session.editorHandlers['editor.run']()
  assert.deepEqual((await session.editorHandlers['editor.console']()).lines, ['Flutter run key commands.'])
})

test('an old terminal read cannot end the next run', async () => {
  const { session, host } = fixture()
  await session.startRun()
  let finish
  host['terminal.read'] = () => new Promise((resolve) => { finish = resolve })
  const old = session.tick()
  host['terminal.read'] = () => ({ lines: ['Application finished.'] })
  await session.tick()
  await session.startRun()
  finish({ lines: ['Application finished.'] })
  await old
  assert.equal(session.snapshot().state, 'starting')
})
