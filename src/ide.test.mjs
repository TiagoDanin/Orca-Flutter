// The Dart IDE editor's worker against the real `dart`: language server and VM service.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createDebugger } from './debugger.mjs'
import { killTree } from './dtd.mjs'
import { applyTextEdits, createEditorService, matchingFiles } from './editor-service.mjs'
import { adbPath, logCommand, parseFvm, parseOutdated, validSdkVersion } from './tools.mjs'
import { flutterCommand, sdkExecutable } from './sdk.mjs'
import { widgetItems } from './vm.mjs'

const hasDart = spawnSync('dart --version', { shell: true }).status === 0
const skip = hasDart ? false : 'dart is not on PATH'
const project = () => {
  const root = mkdtempSync(join(tmpdir(), 'flutter-ide-'))
  mkdirSync(join(root, 'lib'))
  writeFileSync(join(root, 'pubspec.yaml'), "name: ide\nenvironment:\n  sdk: ^3.0.0\n")
  return root
}
const remove = (root) => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

test('text edits apply by line and column, from the end', () => {
  const at = (line, character) => ({ line, character })
  const edit = (from, to, newText) => ({ range: { start: from, end: to }, newText })
  assert.equal(applyTextEdits('ab\ncd\n', [edit(at(0, 0), at(0, 0), 'x'), edit(at(1, 1), at(1, 2), 'YY'), edit(at(0, 0), at(0, 0), 'z')]), 'xzab\ncYY\n')
})

test('the language server completes, finds a definition and renames across files', { skip, timeout: 120_000 }, async () => {
  const root = project()
  const main = "import 'other.dart';\n\nvoid main() {\n  final greeter = Greeter();\n  greeter.gre\n}\n"
  writeFileSync(join(root, 'lib', 'main.dart'), main)
  writeFileSync(join(root, 'lib', 'other.dart'), 'class Greeter {\n  String greet() => "hi";\n}\n')
  const opened = []
  const service = createEditorService({
    orca: { panels: { post() {} }, host: { call: async (method, params) => opened.push([method, params.path]) }, log() {} },
    context: async () => ({ ws: { id: 'A', path: root, dart: 'dart' } }),
    focusedRun: async () => null
  })
  const send = (text) => {
    service.handlers['editor.upload']({ id: 't', index: 0, total: 1, chunk: text })
    return 't'
  }
  try {
    assert.deepEqual(matchingFiles(root, main.replaceAll('\n', '\r\n')), [join(root, 'lib', 'main.dart')])
    assert.equal((await service.handlers['editor.locate']({ textId: send(main) })).file, 'lib/main.dart')
    const doc = () => ({ file: 'lib/main.dart', textId: send(main) })
    const { items } = await service.handlers['editor.complete']({ ...doc(), position: { line: 4, character: 13 }, prefix: 'gre' })
    assert.ok(items.some((i) => i.label.startsWith('greet')), JSON.stringify(items))
    const found = await service.handlers['editor.definition']({ ...doc(), position: { line: 3, character: 20 } })
    assert.equal(found.file, 'lib/other.dart')
    assert.equal(opened[0][0], 'editor.open')
    const params = { position: { line: 3, character: 20 }, newName: 'Host' }
    assert.deepEqual((await service.handlers['editor.rename']({ ...doc(), ...params })).confirm, ['lib/other.dart'])
    const renamed = await service.handlers['editor.rename']({ ...doc(), ...params, confirm: true })
    assert.match(renamed.text, /= Host\(\)/)
    assert.match(readFileSync(join(root, 'lib', 'other.dart'), 'utf8'), /class Host/)
    await assert.rejects(service.handlers['editor.analyze']({ file: '../x.dart', textId: send(main) }), /workspace/)
  } finally {
    await service.dispose()
    remove(root)
  }
})

test('the debugger stops at a breakpoint, reads variables, steps and detaches', { skip, timeout: 60_000 }, async () => {
  const root = project()
  const file = join(root, 'lib', 'app.dart')
  writeFileSync(file, "void main() async {\n  await Future.delayed(const Duration(seconds: 2));\n  var count = 41;\n  count++;\n  print(count);\n  await Future.delayed(const Duration(seconds: 1));\n}\n")
  const child = spawn('dart run --enable-vm-service=0 lib/app.dart', { cwd: root, shell: true, windowsHide: true, detached: process.platform !== 'win32' })
  const waiting = []
  const states = []
  const debug = createDebugger((state) => {
    states.push(state)
    for (const check of waiting.splice(0)) check()
  })
  const until = (matches) =>
    new Promise((resolve) => {
      const check = () => {
        const found = states.find(matches)
        if (found) {
          states.length = 0
          resolve(found)
        } else waiting.push(check)
      }
      check()
    })
  try {
    const uri = await new Promise((resolve, reject) => {
      let output = ''
      const read = (chunk) => {
        output += chunk
        const match = /listening on (http:\S+)/.exec(output)
        if (match) resolve(match[1])
      }
      child.stdout.on('data', read)
      child.stderr.on('data', read)
      child.on('exit', () => reject(new Error(output)))
    })
    await debug.toggleBreakpoint(file, 4)
    await debug.attach(uri)
    const { paused } = await until((s) => s.paused)
    assert.equal(paused.frames[0].line, 4)
    assert.deepEqual(paused.frames[0].variables.find((v) => v.name === 'count'), { name: 'count', value: '41' })
    assert.equal(await debug.evaluate('count * 2'), '82')
    await debug.resume('Over')
    const next = await until((s) => s.paused?.frames[0].line === 5)
    assert.equal(next.paused.frames[0].variables.find((v) => v.name === 'count').value, '42')
    await debug.detach()
    assert.equal(debug.state().connected, false)
  } finally {
    await debug.detach()
    killTree(child.pid)
    await new Promise((resolve) => setTimeout(resolve, 500))
    remove(root)
  }
})

test('SDK path, dependency, FVM, log and widget tree helpers', () => {
  assert.equal(sdkExecutable('C:\\flutter\\', 'flutter', 'win32'), 'C:\\flutter\\bin\\flutter.bat')
  assert.equal(sdkExecutable('/opt/flutter', 'dart', 'linux'), '/opt/flutter/bin/dart')
  assert.throws(() => sdkExecutable('C:\\Program Files\\flutter', 'flutter', 'win32'), /spaces/)
  assert.equal(flutterCommand(null, 'flutter', ''), 'flutter')
  const outdated = { packages: [{ package: 'http', kind: 'direct', current: { version: '1.0.0' }, upgradable: { version: '1.1.0' }, latest: { version: '2.0.0' } }, { package: 'x', kind: 'transitive' }] }
  assert.deepEqual(parseOutdated(`warning\n${JSON.stringify(outdated)}`).map((p) => [p.name, p.current, p.latest]), [['http', '1.0.0', '2.0.0']])
  const fvm = parseFvm('{"versions":[{"name":"3.41.1","flutterSdkVersion":"3.41.1"}]}', '{"versions":[{"version":"3.50.4","channel":"stable"},{"version":"1; rm","channel":"x"}]}')
  assert.deepEqual(fvm, { installed: [{ name: '3.41.1', flutter: '3.41.1' }], releases: [{ version: '3.50.4', channel: 'stable' }] })
  assert.ok(validSdkVersion('stable') && !validSdkVersion('-x') && !validSdkVersion('a b'))
  assert.deepEqual(logCommand({ id: 'emulator-5554', platformType: 'android' }, true)[1].slice(-1), ['*:E'])
  assert.throws(() => logCommand({ id: 'chrome', platformType: 'web' }), /Android/)
  assert.ok(adbPath({}, 'linux') === 'adb')
  const { items, locations } = widgetItems({ description: 'MyApp', creationLocation: { file: 'file:///a/lib/main.dart', line: 3 }, children: [{ description: 'Text' }] })
  assert.deepEqual(items, [{ key: 'w0', label: 'MyApp', description: 'main.dart:3', children: [{ key: 'w1', label: 'Text' }] }])
  assert.equal(locations.get('w0').line, 3)
})
