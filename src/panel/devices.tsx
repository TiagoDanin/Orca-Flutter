// Devices, offline emulators, the form of a new emulator, and the platforms the project can still enable.
import { atom, Button, Heading, IconButton, Input, List, ListItem, Row, Spinner, Stack, Text, plugin, read, set } from 'orca'
import { ask, fail, guarded } from './common'
import { applySnapshot, selectedDevice } from './snapshot'

type Device = { id: string; name: string; platform: string; platformType?: string | null; emulatorId?: string | null }
type Emulator = { id: string; name: string; platform: string; platformType?: string | null }
type Project = { platforms: string[]; extensions: string[] }

const DEVICE_ICONS: Record<string, string> = { android: 'rocket', ios: 'rocket', web: 'globe' }

const PLATFORM_NAMES: Record<string, string> = { android: 'Android', ios: 'iOS', web: 'Web', macos: 'macOS', windows: 'Windows', linux: 'Linux', fuchsia: 'Fuchsia' }
const platformName = (type: string | null | undefined): string => PLATFORM_NAMES[type ?? ''] ?? type ?? ''

const devices = atom<Device[]>([])
const emulators = atom<Emulator[]>([])
// The DevTools section lists the extensions.
export const project = atom<Project>({ platforms: [], extensions: [] })

// Platform types of the devices and emulators decide which "Enable <platform>" rows show (Dart-Code device_manager.ts).
export async function refreshProject(): Promise<void> {
  try {
    const types = [...read(devices).map((d) => d.platformType), ...read(emulators).map((e) => e.platformType)].filter(Boolean)
    set(project, await plugin.request('flutter.project', { platformTypes: types }, { timeoutMs: 30000 }))
  } catch (error) {
    fail(error)
  }
}

export async function refreshDevices(): Promise<void> {
  try {
    const { devices: list, ...snapshot } = await plugin.request('flutter.devices', {}, { timeoutMs: 60000 })
    set(devices, list)
    applySnapshot(snapshot)
    void refreshProject()
  } catch (error) {
    fail(error)
  }
}

export async function refreshEmulators(): Promise<void> {
  try {
    const { emulators: list } = await plugin.request('flutter.emulators', {}, { timeoutMs: 60000 })
    set(emulators, list as Emulator[])
    void refreshProject()
  } catch (error) {
    fail(error)
  }
}

// Starts the emulator or simulator, then looks for the new device while it boots.
const launchEmulator = (id: string) =>
  guarded(async () => {
    const message = (await plugin.request('flutter.launchEmulator', { id })).message
    if (typeof setTimeout === 'function') for (const seconds of [15, 30, 60]) setTimeout(() => void refreshDevices(), seconds * 1000)
    return message
  })

const emulatorForm = atom(false)
const emulatorName = atom('')
const creating = atom(false)

const toggleEmulatorForm = (): void => set(emulatorForm, !read(emulatorForm))

// The form behind the + of Devices.
function NewEmulator() {
  if (!read(emulatorForm)) return null
  const create = async () => {
    if (read(creating) || !read(emulatorName)) return
    set(creating, true)
    // The form stays open with the name when it fails, so it can be fixed.
    await guarded(async () => {
      const { message } = await plugin.request('flutter.createEmulator', { name: read(emulatorName) }, { timeoutMs: 120000 })
      set(emulatorName, '')
      set(emulatorForm, false)
      void refreshEmulators()
      return message
    })
    set(creating, false)
  }
  return (
    <Stack gap="xs">
      <Input
        label="New Android emulator"
        placeholder="Name, such as pixel_dev"
        value={read(emulatorName)}
        onChange={(v: string) => set(emulatorName, v)}
        onSubmit={() => void create()}
      />
      {read(creating) ? (
        <Spinner label="Creating the emulator" />
      ) : (
        <Row gap="xs">
          <Button size="sm" disabled={!read(emulatorName)} onPress={() => void create()}>Create</Button>
          <Button size="sm" variant="ghost" onPress={toggleEmulatorForm}>Cancel</Button>
        </Row>
      )}
    </Stack>
  )
}

export function Devices() {
  const list = read(devices)
  const chosen = read(selectedDevice)
  const { platforms } = read(project)
  // As in the Dart-Code device picker: emulators that are not already running, as "Offline Emulators".
  const running = new Set(list.map((d) => d.emulatorId).filter(Boolean))
  const offline = read(emulators).filter((e) => !running.has(e.id))
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Heading>Devices</Heading>
        <Row gap="xs">
          <IconButton icon="add" label="New emulator" onPress={toggleEmulatorForm} />
          <IconButton icon="refresh" label="Refresh devices" onPress={() => (void refreshDevices(), void refreshEmulators())} />
        </Row>
      </Row>
      <NewEmulator />
      {list.length === 0 && offline.length === 0 ? <Text muted>Connect a device or create an emulator</Text> : null}
      {/* One list: what is ready to run first, then what a press starts. */}
      <List label="Devices">
        {list.map((d) => (
          <ListItem
            key={d.id}
            icon={DEVICE_ICONS[d.platformType ?? ''] ?? 'terminal'}
            title={d.name}
            description={[platformName(d.platformType) === d.name ? '' : platformName(d.platformType), d.id === chosen ? 'selected for Run' : ''].filter(Boolean).join(' · ') || undefined}
            current={d.id === chosen}
            onPress={() => void ask('flutter.selectDevice', { id: d.id }, 60000)}
          />
        ))}
        {offline.map((e) => (
          <ListItem
            key={`emulator:${e.id}`}
            icon="play"
            title={e.name}
            description={`${platformName(e.platformType)} emulator · press to start`}
            onPress={() => void launchEmulator(e.id)}
          />
        ))}
      </List>
      {platforms.length > 0 ? (
        <List label="Platforms to enable">
          {platforms.map((p) => (
            <ListItem key={p} icon="add" title={`Enable ${platformName(p)} for this project`} onPress={() => void ask('flutter.enablePlatform', { platform: p })} />
          ))}
        </List>
      ) : null}
    </Stack>
  )
}
