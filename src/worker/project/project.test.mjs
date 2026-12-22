import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { parseAnalyze } from './analyze.mjs'
import { appTarget, flutterApps } from './apps.mjs'
import { availableTargets, buildArgs } from './build.mjs'
import { parseOutdated } from './dependencies.mjs'
import { parseFvm, validSdkVersion } from './fvm.mjs'
import { enablablePlatforms, packageRoots, parseExtensionName } from './platforms.mjs'

test('parseAnalyze reads `dart analyze --format=machine` (real output) and unescapes it', () => {
  const out = [
    "ERROR|COMPILE_TIME_ERROR|INVALID_ASSIGNMENT|C:\\\\Users\\\\tiago\\\\a.dart|2|11|4|A value of type 'String' can't be assigned to a variable of type 'int'.",
    "WARNING|STATIC_WARNING|UNUSED_LOCAL_VARIABLE|C:\\\\Users\\\\tiago\\\\a.dart|2|7|1|The value of the local variable 'x' isn't used.",
    'INFO|LINT|x|/p/b.dart|1|1|1|pipe \\| inside',
    'Analyzing...'
  ].join('\r\n')
  const problems = parseAnalyze(out)
  assert.equal(problems.length, 3)
  assert.deepEqual(problems[0], {
    severity: 'error',
    code: 'INVALID_ASSIGNMENT',
    file: 'C:\\Users\\tiago\\a.dart',
    line: 2,
    column: 11,
    message: "A value of type 'String' can't be assigned to a variable of type 'int'."
  })
  assert.equal(problems[2].message, 'pipe | inside')
  assert.equal(parseAnalyze(out, 1).length, 1)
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

test('parseOutdated keeps the direct dependencies', () => {
  const outdated = { packages: [{ package: 'http', kind: 'direct', current: { version: '1.0.0' }, upgradable: { version: '1.1.0' }, latest: { version: '2.0.0' } }, { package: 'x', kind: 'transitive' }] }
  assert.deepEqual(parseOutdated(`warning\n${JSON.stringify(outdated)}`).map((p) => [p.name, p.current, p.latest]), [['http', '1.0.0', '2.0.0']])
})

test('FVM versions that are not plain names are refused', () => {
  const fvm = parseFvm('{"versions":[{"name":"3.41.1","flutterSdkVersion":"3.41.1"}]}', '{"versions":[{"version":"3.50.4","channel":"stable"},{"version":"1; rm","channel":"x"}]}')
  assert.deepEqual(fvm, { installed: [{ name: '3.41.1', flutter: '3.41.1' }], releases: [{ version: '3.50.4', channel: 'stable' }] })
  assert.ok(validSdkVersion('stable') && !validSdkVersion('-x') && !validSdkVersion('a b'))
})

test('enablablePlatforms offers device platform types the project lacks', () => {
  assert.deepEqual(enablablePlatforms(['android', 'ios'], ['android', 'macos', 'web', 'web']), ['macos', 'web'])
  assert.deepEqual(enablablePlatforms([], ['android', 'bogus']), ['android'])
})

test('parseExtensionName reads the name key', () => {
  assert.equal(parseExtensionName('name: provider\nversion: 0.0.1\nissueTracker: x\n'), 'provider')
  assert.equal(parseExtensionName('# c\nname: "shared_preferences"\n'), 'shared_preferences')
  assert.equal(parseExtensionName('version: 1\n'), null)
})

test('packageRoots resolves relative and file uris', () => {
  // Built with resolve() and pathToFileURL() so the expectation holds on Windows too (file:///pub needs a drive there).
  const absolute = resolve('/pub/provider-6.0.0')
  const json = JSON.stringify({ packages: [{ rootUri: '../' }, { rootUri: pathToFileURL(absolute).href }, { rootUri: '../../x%20y' }] })
  assert.deepEqual(packageRoots(json, resolve('/app/.dart_tool')), [resolve('/app'), absolute, resolve('/x y')])
})
