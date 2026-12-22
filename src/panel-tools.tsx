// Widget tree, device log, new emulator, dependencies and FVM; panel.tsx places each in its section.
import { atom, Button, CodeView, IconButton, Input, List, ListItem, Row, Spinner, Stack, Switch, Text, Tree, plugin, read, set } from 'orca'
import { guarded } from './panel-common'

type Node = { key: string; label: string; description?: string; children?: Node[] }
type Log = { running: boolean; device: string | null; lines: string[] }
type Dependency = { name: string; kind: string; current: string | null; upgradable: string | null; latest: string | null; discontinued: boolean }
type Fvm = { available: boolean; installed: { name: string }[]; releases: { version: string; channel: string }[] }

const widgets = atom<Node[]>([])
const log = atom<Log>({ running: false, device: null, lines: [] })
const errorsOnly = atom(true)
const emulatorName = atom('')
const dependencies = atom<Dependency[] | null>(null)
const fvm = atom<Fvm | null>(null)
const version = atom('')

export const applyLog = (state: Log): void => set(log, state)

const ask = (name: string, input: Record<string, unknown> = {}, timeoutMs = 120000) =>
  guarded(async () => (await plugin.request(name, input, { timeoutMs })).message)

const refreshWidgets = () =>
  guarded(async () => {
    set(widgets, (await plugin.request('flutter.widgets', {}, { timeoutMs: 30000 })).items)
  })

const refreshDependencies = () =>
  guarded(async () => {
    set(dependencies, (await plugin.request('flutter.dependencies', {}, { timeoutMs: 120000 })).packages)
  })

const refreshFvm = (releases: boolean) =>
  guarded(async () => {
    set(fvm, await plugin.request('flutter.fvm', { releases }, { timeoutMs: 120000 }))
  })

export function Widgets() {
  const items = read(widgets)
  return (
    <Stack gap="xs">
      <Button variant="ghost" onPress={() => void refreshWidgets()}>
        {items.length ? 'Refresh tree' : 'Load tree'}
      </Button>
      {items.length ? (
        <Tree label="Widgets" items={items} onSelect={({ key }: { key: string }) => void ask('flutter.openWidget', { key })} />
      ) : (
        <Text muted>Needs a debug run</Text>
      )}
    </Stack>
  )
}

export function DeviceLog() {
  const state = read(log)
  return (
    <Stack gap="xs">
      <Switch label="Errors only" checked={read(errorsOnly)} onChange={(on: boolean) => set(errorsOnly, on)} />
      <Row gap="xs">
        <Button onPress={() => void ask('flutter.startLog', { errors: read(errorsOnly) })}>{state.running ? 'Restart' : 'Start'}</Button>
        {state.running ? (
          <Button variant="ghost" onPress={() => void ask('flutter.stopLog')}>
            Stop
          </Button>
        ) : null}
      </Row>
      <Text muted size="xs">{state.device ? `${state.device}: last ${state.lines.length} lines` : 'Android devices and iOS simulators'}</Text>
      {state.lines.length ? <CodeView label="Device log" code={state.lines.join('\n').slice(-60000)} maxHeight={320} /> : null}
    </Stack>
  )
}

const emulatorForm = atom(false)
const creating = atom(false)

export const toggleEmulatorForm = (): void => set(emulatorForm, !read(emulatorForm))

// The form behind the + of Devices. `onCreated` reloads the list so the new emulator shows.
export function NewEmulator({ onCreated }: { onCreated: () => void }) {
  if (!read(emulatorForm)) return null
  const create = async () => {
    if (read(creating) || !read(emulatorName)) return
    set(creating, true)
    // The form stays open with the name when it fails, so it can be fixed.
    await guarded(async () => {
      const { message } = await plugin.request('flutter.createEmulator', { name: read(emulatorName) }, { timeoutMs: 120000 })
      set(emulatorName, '')
      set(emulatorForm, false)
      onCreated()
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

// The dependency last pressed: Upgrade and Remove act on it.
const pickedPackage = atom<string | null>(null)

function PackageActions({ p }: { p: Dependency }) {
  const major = p.latest !== null && p.latest !== p.upgradable
  return (
    <Row gap="xs">
      <Text size="xs">{p.name}</Text>
      <Button size="sm" disabled={p.current === p.latest} onPress={() => void ask('flutter.upgradeDependency', { name: p.name, major })}>
        Upgrade
      </Button>
      <Button size="sm" variant="outline" tone="danger" onPress={() => void ask('flutter.removeDependency', { name: p.name })}>
        Remove
      </Button>
    </Row>
  )
}

export function Dependencies() {
  const list = read(dependencies)
  const chosen = list?.find((p) => p.name === read(pickedPackage))
  return (
    <Stack gap="xs">
      <Button variant="ghost" onPress={() => void refreshDependencies()}>
        {list ? 'Refresh' : 'Load dependencies'}
      </Button>
      {list?.length === 0 ? <Text muted>No dependencies</Text> : null}
      {chosen ? <PackageActions p={chosen} /> : null}
      {list?.length ? (
        <List label="Dependencies">
          {list.map((p) => {
            const outdated = p.latest !== null && p.current !== p.latest
            return (
              <ListItem
                key={p.name}
                icon={p.discontinued ? 'warning' : outdated ? 'upload' : 'check'}
                title={p.name}
                description={[
                  p.current ?? 'not resolved',
                  outdated ? `→ ${p.latest}` : '',
                  p.kind === 'dev' ? 'dev' : '',
                  p.discontinued ? 'discontinued' : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
                current={p.name === chosen?.name}
                onPress={() => set(pickedPackage, p.name)}
              />
            )
          })}
        </List>
      ) : null}
    </Stack>
  )
}

export function FlutterVersions() {
  const state = read(fvm)
  const typed = read(version)
  return (
    <Stack gap="xs">
      <Row gap="xs">
        <Button variant="ghost" onPress={() => void refreshFvm(false)}>
          Installed
        </Button>
        <Button variant="ghost" onPress={() => void refreshFvm(true)}>
          Releases
        </Button>
      </Row>
      {state && !state.available ? <Text muted>FVM was not found on PATH (https://fvm.app)</Text> : null}
      <Input label="Version or channel" placeholder="stable" value={typed} onChange={(v: string) => set(version, v)} />
      <Row gap="xs">
        <Button onPress={() => void ask('flutter.fvmAction', { action: 'use', version: read(version) })}>Use</Button>
        <Button variant="ghost" onPress={() => void ask('flutter.fvmAction', { action: 'install', version: read(version) })}>
          Install
        </Button>
        <IconButton icon="delete" label="Remove this version" onPress={() => void ask('flutter.fvmAction', { action: 'remove', version: read(version) })} />
      </Row>
      {state?.installed.length ? (
        <List label="Installed SDKs">
          {state.installed.map((v) => (
            <ListItem key={v.name} icon="package" title={v.name} current={v.name === typed} onPress={() => set(version, v.name)} />
          ))}
        </List>
      ) : null}
      {state?.releases.length ? (
        <List label="Flutter releases">
          {state.releases.map((r) => (
            <ListItem key={`${r.channel}:${r.version}`} icon="download" title={r.version} description={r.channel} current={r.version === typed} onPress={() => set(version, r.version)} />
          ))}
        </List>
      ) : null}
    </Stack>
  )
}
