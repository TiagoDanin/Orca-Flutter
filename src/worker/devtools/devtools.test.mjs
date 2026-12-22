import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDevToolsLine, parseDtdLine } from './dtd.mjs'
import { DEVTOOLS_PAGES, pageUrl } from './pages.mjs'
import { extractValue, nextValue, TOGGLES, vmWsUrl, widgetItems } from './vm-service.mjs'

test('pageUrl builds DevTools page urls for a server root and for the flutter run link', () => {
  assert.equal(pageUrl('http://127.0.0.1:9101/', 'memory', { vmServiceUri: 'http://127.0.0.1:5000/abc=/' }),
    'http://127.0.0.1:9101/memory?uri=http%3A%2F%2F127.0.0.1%3A5000%2Fabc%3D%2F')
  // web: the link has a token and /devtools/ in the path, and that prefix must stay
  assert.equal(pageUrl('http://127.0.0.1:50374/TOKEN=/devtools/?uri=ws://x/ws', 'provider_ext'),
    'http://127.0.0.1:50374/TOKEN=/devtools/provider_ext')
  assert.equal(pageUrl('http://127.0.0.1:9101', 'editorSidebar', { ide: true }), 'http://127.0.0.1:9101/editorSidebar?ide=VSCode&dashTool=orca&dashIdeName=Orca')
  assert.equal(pageUrl('javascript:alert(1)', 'memory'), null)
  assert.equal(pageUrl('http://127.0.0.1:9101/', '../x'), null)
  assert.equal(pageUrl(undefined, 'memory'), null)
  for (const p of DEVTOOLS_PAGES) assert.ok(pageUrl('http://localhost:1/', p.id))
})

test('parseDtdLine and parseDevToolsLine read the machine output of dart', () => {
  assert.deepEqual(parseDtdLine('{"tooling_daemon_details":{"uri":"ws://127.0.0.1:1/x=","trusted_client_secret":"s"}}'), { uri: 'ws://127.0.0.1:1/x=', secret: 's' })
  assert.equal(parseDtdLine('Hello'), null)
  assert.deepEqual(parseDevToolsLine('{"event":"server.started","method":"server.started","params":{"host":"127.0.0.1","port":9101,"pid":1}}'), { host: '127.0.0.1', port: 9101 })
  assert.equal(parseDevToolsLine('{"event":"server.dtdStarted","params":{"uri":"ws://x"}}'), null)
})

test('parseDevToolsLine refuses a host that is not a plain address', () => {
  assert.equal(parseDevToolsLine('{"event":"server.started","params":{"host":"x; calc","port":9101}}'), null)
})

test('vmWsUrl turns the flutter run uri into the websocket', () => {
  assert.equal(vmWsUrl('http://127.0.0.1:50374/7J-ZfKQdDhI=/'), 'ws://127.0.0.1:50374/7J-ZfKQdDhI=/ws')
  assert.equal(vmWsUrl('http://127.0.0.1:50374/7J-ZfKQdDhI='), 'ws://127.0.0.1:50374/7J-ZfKQdDhI=/ws')
  assert.equal(vmWsUrl('ws://127.0.0.1:1/x=/ws'), 'ws://127.0.0.1:1/x=/ws')
  assert.equal(vmWsUrl('file:///x'), null)
  assert.equal(vmWsUrl('nope'), null)
})

test('vmWsUrl only connects to this machine, because the uri comes from the app output', () => {
  assert.equal(vmWsUrl('http://localhost:1/x=/'), 'ws://localhost:1/x=/ws')
  assert.equal(vmWsUrl('http://[::1]:1/x=/'), 'ws://[::1]:1/x=/ws')
  assert.equal(vmWsUrl('http://evil.example:80/x=/'), null)
  assert.equal(vmWsUrl('http://192.168.0.9:1/x=/'), null)
})

test('toggle values follow Dart-Code', () => {
  assert.equal(extractValue('true'), true)
  assert.equal(extractValue('1.0'), 1)
  assert.equal(nextValue(TOGGLES.repaintRainbow, false), true)
  assert.equal(nextValue(TOGGLES.repaintRainbow, true), false)
  assert.equal(nextValue(TOGGLES.slowAnimations, 1), 5)
  assert.equal(nextValue(TOGGLES.slowAnimations, 5), 1)
})

test('widgetItems turns the inspector tree into panel items and keeps the source locations', () => {
  const { items, locations } = widgetItems({ description: 'MyApp', creationLocation: { file: 'file:///a/lib/main.dart', line: 3 }, children: [{ description: 'Text' }] })
  assert.deepEqual(items, [{ key: 'w0', label: 'MyApp', description: 'main.dart:3', children: [{ key: 'w1', label: 'Text' }] }])
  assert.equal(locations.get('w0').line, 3)
})
