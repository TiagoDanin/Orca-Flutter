import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDevices, parseEmulators, platformTypeOf, validDeviceId, waitForNewDevice } from './device-list.mjs'
import { adbPath, logCommand } from './device-log.mjs'

test('device ids with shell characters are refused', () => {
  for (const id of ['emulator-5554', 'chrome', '00008030-001A:0E', 'a.b_c']) assert.ok(validDeviceId(id), id)
  for (const id of ['', 'a b', 'x;rm -rf', '$(id)', 'a&b', "a'b", undefined, 5]) assert.ok(!validDeviceId(id), String(id))
})

test('parseDevices keeps supported devices and ignores text around the JSON', () => {
  const out = `Downloading stuff...\n[{"name":"Pixel 7","id":"emulator-5554","isSupported":true,"targetPlatform":"android-x64"},` +
    `{"name":"Old","id":"old","isSupported":false},{"name":"Bad","id":"a;b","isSupported":true}]\n`
  assert.deepEqual(parseDevices(out), [{ id: 'emulator-5554', name: 'Pixel 7', platform: 'android-x64', platformType: 'android', emulatorId: null }])
  assert.throws(() => parseDevices('no json here'), /no JSON/)
})

test('parseEmulators reads the table from `flutter emulators` (real output)', () => {
  const out = [
    '1 available emulator:',
    '',
    'Id          • Name        • Manufacturer • Platform',
    '',
    'FlutterOnly • FlutterOnly • Generic      • android',
    '',
    "To run an emulator, run 'flutter emulators --launch <emulator id>'."
  ].join('\n')
  assert.deepEqual(parseEmulators(out), [{ id: 'FlutterOnly', name: 'FlutterOnly', platform: 'android', platformType: 'android' }])
  assert.deepEqual(parseEmulators('No emulators available.'), [])
})

test('platformTypeOf maps flutter targetPlatform values', () => {
  assert.equal(platformTypeOf('android-arm64'), 'android')
  assert.equal(platformTypeOf('darwin'), 'macos')
  assert.equal(platformTypeOf('web-javascript'), 'web')
  assert.equal(platformTypeOf('ios'), 'ios')
  assert.equal(platformTypeOf('wat'), null)
})

test('waitForNewDevice returns the device that appears, and gives up when told to', async () => {
  const lists = [[{ id: 'chrome' }], [{ id: 'chrome' }, { id: 'emulator-5554' }]]
  const found = await waitForNewDevice(async () => lists.shift(), new Set(['chrome']), { delay: 0 })
  assert.equal(found.id, 'emulator-5554')
  assert.equal(await waitForNewDevice(async () => [{ id: 'x' }], new Set(), { delay: 0, stop: () => true }), null)
})

test('the log command filters errors and refuses devices without a log', () => {
  assert.deepEqual(logCommand({ id: 'emulator-5554', platformType: 'android' }, true)[1].slice(-1), ['*:E'])
  assert.throws(() => logCommand({ id: 'chrome', platformType: 'web' }), /Android/)
  assert.ok(adbPath({}, 'linux') === 'adb')
})
