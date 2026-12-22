import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { availableTargets, buildArgs } from './build.mjs'
import { saveConfiguration, toForm } from './launch-edit.mjs'
import { launchConfigurations, parseJsonc, runCommandText } from './launch.mjs'
import { appTarget, flutterApps } from './project.mjs'
import { namePattern, parseLcov, testCommand, testReport, withFiles } from './testing.mjs'

test('env and cwd reach the command in each shell, quoted', () => {
  const options = { env: { API: "a'b c" }, dir: 'apps/mobile' }
  assert.equal(
    runCommandText('flutter run', [], './setup.sh', 'chrome', { ...options, platform: 'linux' }),
    `./setup.sh && cd "apps/mobile" && env API='a'\\''b c' flutter run -d chrome`
  )
  assert.equal(
    runCommandText('flutter run', ["--dart-define=A=x'; rm y"], null, null, { ...options, platform: 'win32' }),
    `$env:API='a''b c'; cd "apps/mobile" && flutter run '--dart-define=A=x''; rm y'`
  )
  assert.throws(() => runCommandText('flutter run', [], null, null, { env: { 'A;B': '1' } }), /variable name/)
  assert.throws(() => runCommandText('flutter run', [], null, null, { dir: 'a$(x)' }), /Unsupported/)
})

const LAUNCH = `{
  // keep me
  "configurations": [
    { "type": "dart", "name": "uat", "args": ["--flavor", "uat", "--no-dds"], "noDebug": true },
    // and me
    { "type": "dart", "name": "dev" }
  ]
}`

test('the editor rewrites only its entry, keeping comments and unknown fields', () => {
  const [uat] = parseJsonc(LAUNCH).configurations
  const form = { ...toForm(uat), name: 'qa', program: 'lib/main_qa.dart', dartDefines: 'URL=http://x?a=1', env: 'K=v', cwd: 'app', deviceId: 'chrome' }
  assert.equal(form.flavor, 'uat')
  assert.equal(form.args, '--no-dds')
  const saved = saveConfiguration(LAUNCH, 'uat', form)
  assert.match(saved, /\/\/ keep me[\s\S]*\/\/ and me/)
  const [qa, dev] = parseJsonc(saved).configurations
  assert.equal(qa.noDebug, true)
  assert.deepEqual(qa.args, ['--no-dds', '--flavor', 'uat', '--dart-define=URL=http://x?a=1'])
  assert.deepEqual([qa.program, qa.cwd, qa.deviceId, qa.env, dev.name], ['lib/main_qa.dart', 'app', 'chrome', { K: 'v' }, 'dev'])
  assert.deepEqual(launchConfigurations(saved, null)[0].env, { K: 'v' })
})

test('the editor appends new entries and refuses bad input or a broken file', () => {
  const form = { ...toForm(), name: 'new' }
  for (const text of [null, '{}', '{"version": "0.2.0"}', '{"configurations": []}', LAUNCH]) {
    assert.ok(parseJsonc(saveConfiguration(text, null, form)).configurations.some((c) => c.name === 'new'), String(text))
  }
  assert.throws(() => saveConfiguration(LAUNCH, null, { ...form, name: 'dev' }), /already/)
  assert.throws(() => saveConfiguration(LAUNCH, null, { ...form, env: 'novalue' }), /KEY=value/)
  assert.throws(() => saveConfiguration(LAUNCH, null, { ...form, deviceId: 'a b' }), /device id/)
  assert.throws(() => saveConfiguration('{ broken', null, form))
})

test('a monorepo runs the app below the root, or the one the configuration names', () => {
  const root = mkdtempSync(join(tmpdir(), 'flutter-mono-'))
  try {
    for (const [dir, main] of [['apps/a', true], ['apps/b', true], ['packages/ui', false]]) {
      mkdirSync(join(root, dir, 'lib'), { recursive: true })
      writeFileSync(join(root, dir, 'pubspec.yaml'), 'dependencies:\n  flutter:\n    sdk: flutter\n')
      if (main) writeFileSync(join(root, dir, 'lib', 'main.dart'), 'void main() {}')
    }
    assert.deepEqual(flutterApps(root).sort(), ['apps/a', 'apps/b'])
    assert.equal(appTarget(root, null, 'apps/b').dir, join(root, 'apps', 'b'))
    assert.deepEqual(appTarget(root, { program: 'apps/b/lib/main.dart' }, 'apps/a'), { dir: join(root, 'apps', 'b'), program: 'lib/main.dart' })
    assert.equal(appTarget(root, { cwd: '${workspaceFolder}/packages/ui' }).dir, join(root, 'packages', 'ui'))
    assert.throws(() => appTarget(root, { cwd: '..' }), /not a folder/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('build keeps only the flags build understands', () => {
  const args = ['--flavor', 'uat', '--no-dds', '--dart-define=A=1', '-d', 'chrome']
  assert.deepEqual(buildArgs('apk', 'release', args, 'lib/x.dart'), ['build', 'apk', '--release', '--flavor', 'uat', '--dart-define=A=1', '-t', 'lib/x.dart'])
  assert.deepEqual(buildArgs('web', 'profile', args), ['build', 'web', '--profile', '--dart-define=A=1'])
  assert.throws(() => buildArgs('x; rm', 'release'), /target/)
  assert.deepEqual(availableTargets(['android', 'ios', 'windows'], 'win32').map((t) => t.id), ['apk', 'appbundle', 'windows'])
})

test('the test tree nests groups, marks failures and names them for a rerun', () => {
  const report = testReport(process.cwd())
  const events = [
    { type: 'suite', suite: { id: 0, path: 'test/a_test.dart' } },
    { type: 'group', group: { id: 2, name: '' } },
    { type: 'group', group: { id: 3, suiteID: 0, name: 'math' } },
    { type: 'testStart', test: { id: 4, name: 'math adds (1+1)', suiteID: 0, groupIDs: [2, 3] } },
    { type: 'error', testID: 4, error: 'Expected: 3\n  Actual: 2' },
    { type: 'testDone', testID: 4, result: 'failure', hidden: false, skipped: false },
    { type: 'testStart', test: { id: 5, name: 'math ok', suiteID: 0, groupIDs: [2, 3] } },
    { type: 'testDone', testID: 5, result: 'success', hidden: false, skipped: false }
  ]
  for (const event of events) report.add(JSON.stringify(event))
  report.add('Building flutter tool...')
  const [file] = report.tree()
  assert.equal(file.icon, 'error')
  assert.deepEqual(file.children[0].children.map((t) => [t.label, t.icon]), [['adds (1+1)', 'error'], ['ok', 'check']])
  assert.deepEqual(report.summary(), { passed: 1, failed: 1, skipped: 0 })
  const command = testCommand('flutter', { targets: report.failed() })
  assert.match(command, /"test\/a_test\.dart" --name "/)
  assert.equal(testCommand('flutter', { targets: [report.target('f:test/a_test.dart')] }), 'flutter test --machine "test/a_test.dart"')
  assert.equal(testCommand('flutter', { targets: [report.target('t:4')] }).includes('--name'), true)
  const group = report.target('g:3')
  assert.deepEqual([group.name, group.group], ['math', true])
  const under = new RegExp(namePattern([group.name], { group: true }))
  assert.ok(under.test('math ok') && under.test('math') && !under.test('mathematics ok'))
  assert.deepEqual(withFiles(report.tree(), ['test/a_test.dart', 'test/b_test.dart']).map((n) => n.label), ['test/a_test.dart', 'test/b_test.dart'])
  const pattern = new RegExp(namePattern(['math adds (1+1)', 'say "hi" $x %y%']))
  assert.ok(pattern.test('math adds (1+1)') && pattern.test('say "hi" $x %y%') && !pattern.test('math adds (1+1) more'))
  assert.doesNotMatch(namePattern(['"$`%']), /["`%]/)
})

test('coverage is per file, least covered first', () => {
  const lcov = 'SF:lib\\a.dart\nDA:1,1\nDA:2,1\nend_of_record\nSF:lib/b.dart\nDA:1,0\nDA:2,4\nend_of_record\n'
  assert.deepEqual(parseLcov(lcov), { percent: 75, files: [{ file: 'lib/b.dart', percent: 50 }, { file: 'lib/a.dart', percent: 100 }] })
})
