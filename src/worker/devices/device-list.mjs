// Reads `flutter devices` and `flutter emulators`. No Orca or process access, so it is unit tested.

// Device and emulator ids are typed into a shell command, so only plain id characters pass
// (adb serials, UDIDs, `chrome`, `windows`, AVD names).
export const validDeviceId = (id) => typeof id === 'string' && /^[A-Za-z0-9._:-]+$/.test(id)

export const validEmulatorName = (name) => typeof name === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(name)

// `flutter devices --machine` has targetPlatform only (android-arm64, darwin, web-javascript...); the Dart-Code
// daemon adds platformType (android, macos, web...). Same mapping, by prefix.
export function platformTypeOf(targetPlatform) {
  const t = String(targetPlatform ?? '')
  if (t.startsWith('android')) return 'android'
  if (t.startsWith('ios')) return 'ios'
  if (t === 'darwin') return 'macos'
  if (t.startsWith('web')) return 'web'
  if (t.startsWith('linux')) return 'linux'
  if (t.startsWith('windows')) return 'windows'
  if (t.startsWith('fuchsia')) return 'fuchsia'
  return null
}

// `flutter devices --machine` prints a JSON array; take it from the first [ to the last ] in case a banner precedes it.
export function parseDevices(stdout) {
  const start = stdout.indexOf('[')
  const end = stdout.lastIndexOf(']')
  if (start < 0 || end < start) throw new Error('flutter devices returned no JSON')
  return JSON.parse(stdout.slice(start, end + 1))
    .filter((d) => d.isSupported !== false && validDeviceId(d.id))
    .map((d) => ({ id: d.id, name: String(d.name ?? d.id), platform: String(d.targetPlatform ?? ''), platformType: platformTypeOf(d.targetPlatform), emulatorId: typeof d.emulatorId === 'string' ? d.emulatorId : null }))
}

// `flutter emulators` prints a table: "Id • Name • Manufacturer • Platform", then help text without bullets.
export function parseEmulators(stdout) {
  const rows = []
  for (const line of stdout.split(/\r?\n/)) {
    const cells = line.split('•').map((cell) => cell.trim())
    if (cells.length === 4 && cells[0] !== 'Id' && validDeviceId(cells[0])) {
      rows.push({ id: cells[0], name: cells[1], platform: cells[3], platformType: cells[3] })
    }
  }
  return rows
}

// Polls `list` for a device that was not there before, e.g. an emulator that is booting. `stop` gives up early.
export async function waitForNewDevice(list, known, { stop = () => false, tries = 24, delay = 5000 } = {}) {
  for (let i = 0; i < tries; i++) {
    await new Promise((done) => setTimeout(done, delay))
    if (stop()) return null
    const found = (await list().catch(() => [])).find((d) => !known.has(d.id))
    if (found) return stop() ? null : found
  }
  return null
}
