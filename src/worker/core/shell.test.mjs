import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runCommandText } from './shell.mjs'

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

test('a device in the arguments replaces the selected one', () => {
  assert.equal(runCommandText('flutter run', ['-d', 'chrome'], null, 'emulator-5554'), 'flutter run -d chrome')
  assert.equal(runCommandText('flutter run', ['--device-id=chrome'], null, 'emulator-5554'), 'flutter run --device-id=chrome')
})

test('runCommandText puts the preLaunchTask first and the device last', () => {
  assert.equal(
    runCommandText('fvm flutter run', ['--flavor', 'uat', '--no-dds'], './setup_env.sh uat', 'emulator-5554'),
    './setup_env.sh uat && fvm flutter run --flavor uat --no-dds -d emulator-5554'
  )
  assert.equal(runCommandText('fvm flutter run'), 'fvm flutter run')
  assert.equal(runCommandText('fvm flutter run', ['--dart-define=A=b c'], null, null), "fvm flutter run '--dart-define=A=b c'")
})
