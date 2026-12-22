import assert from 'node:assert/strict'
import test from 'node:test'
import { editorHandlers } from './editor-protocol.mjs'

function fixture() {
  const calls = []
  const record = (name) => async (...args) => calls.push([name, ...args])
  const handlers = editorHandlers(Object.fromEntries(
    ['selectDevice', 'enablePlatform', 'sendKey', 'openFile', 'openDevToolsPage'].map((name) => [name, record(name)])
  ))
  return { handlers, calls }
}

test('reload and restart only act on the current debug session', async () => {
  const { handlers, calls } = fixture()
  await handlers.hotReload({ debugSessionId: 'other' })
  await handlers.hotReload({ debugSessionId: 'flutter-run' })
  await handlers.hotRestart({ debugSessionId: 'flutter-run' })
  assert.deepEqual(calls, [['sendKey', 'r', 'reloading'], ['sendKey', 'R', 'restarting']])
  await assert.rejects(handlers.hotReload({}), { code: -32602 })
})

test('null and omitted optional params are accepted', async () => {
  const { handlers, calls } = fixture()
  await handlers.selectDevice(undefined)
  await handlers.openDevToolsPage({ page: null })
  assert.deepEqual(calls, [
    ['selectDevice', undefined],
    ['openDevToolsPage', { page: undefined, debugSessionId: undefined, requiresDebugSession: undefined }]
  ])
})

test('bad params are rejected with the Dart-Code error codes', async () => {
  const { handlers, calls } = fixture()
  await assert.rejects(handlers.enablePlatformType({ platformType: '-x' }), { code: -32602 })
  await assert.rejects(handlers.openDevToolsPage({ page: '../x' }), { code: -32602 })
  await assert.rejects(handlers.navigateToCode({ uri: 'not a uri' }), { code: -32602 })
  await assert.rejects(handlers.navigateToCode({ uri: 'file:///a.dart', line: -1 }), { code: -32602 })
  await assert.rejects(handlers.navigateToCode({ uri: 'https://example.com/a.dart' }), { code: 144 })
  assert.deepEqual(calls, [])
})
