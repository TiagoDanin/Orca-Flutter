// Panel states for `orca plugin check` and `orca plugin shot . --scenario <name>`.
import { defineCheck } from 'orca/testing'

const form = { name: 'uat', program: 'lib/main_uat.dart', flavor: 'uat', dartDefines: '', cwd: 'apps/mobile', env: '', deviceId: '', args: '' }
const requests = {
  'flutter.launchConfigurations': {
    local: true,
    selected: 'uat',
    configurations: [
      { name: 'uat', args: ['--flavor', 'uat'], preCommand: null, cwd: 'apps/mobile', env: { API: 'x' }, form },
      { name: 'dev', args: ['--flavor', 'dev'], preCommand: './setup.sh dev', form: { ...form, name: 'dev' } }
    ]
  },
  'flutter.apps': { apps: ['apps/mobile', 'apps/admin'], selected: 'apps/mobile' },
  'flutter.devices': { devices: [{ id: 'emulator-5554', name: 'Pixel 9', platform: 'android-x64', platformType: 'android' }], device: { id: 'emulator-5554', name: 'Pixel 9' }, configuration: 'uat', session: null, state: 'idle' },
  'flutter.emulators': { emulators: [] },
  'flutter.project': { platforms: [], extensions: [] },
  'flutter.buildTargets': { targets: [{ id: 'apk', title: 'Android APK' }, { id: 'appbundle', title: 'Android App Bundle' }, { id: 'web', title: 'Web' }] },
  'flutter.testState': {
    running: false,
    error: null,
    summary: { passed: 2, failed: 1, skipped: 0 },
    tree: [{ key: 'f:test/a_test.dart', label: 'test/a_test.dart', icon: 'error', children: [{ key: 't:1', label: 'adds', icon: 'error', description: 'Expected: 3' }] }],
    coverage: { percent: 72.5, files: [{ file: 'lib/a.dart', path: '/p/lib/a.dart', percent: 50 }, { file: 'lib/b.dart', path: '/p/lib/b.dart', percent: 95 }] }
  }
}
export default defineCheck({ empty: {}, monorepo: { requests } })
