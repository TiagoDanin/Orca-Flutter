import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saveConfiguration, toForm } from './launch-edit.mjs'
import { launchConfigurations, parseJsonc } from './launch-json.mjs'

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
