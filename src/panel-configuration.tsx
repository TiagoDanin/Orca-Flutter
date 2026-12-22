// The launch configurations of .vscode/launch.json, the app of a monorepo, and the editor of an entry.
import { atom, Button, Heading, IconButton, Input, List, ListItem, Row, Select, Stack, Text, Textarea, plugin, read, set, update } from 'orca'
import { fail, guarded } from './panel-common'

type Form = { name: string; program: string; flavor: string; dartDefines: string; cwd: string; env: string; deviceId: string; args: string }
type LaunchConfiguration = { name: string; args: string[]; preCommand: string | null; cwd?: string; env?: Record<string, string>; form: Form }

const EMPTY: Form = { name: '', program: '', flavor: '', dartDefines: '', cwd: '', env: '', deviceId: '', args: '' }

export const configs = atom<LaunchConfiguration[]>([])
export const configuration = atom<string | null>(null)
const local = atom(false)
const apps = atom<{ apps: string[]; selected: string | null }>({ apps: [], selected: null })
// The entry being edited: `original` is its name in the file, null for a new one.
const editing = atom<{ original: string | null; form: Form } | null>(null)

export async function refreshConfigurations(): Promise<void> {
  try {
    const found = await plugin.request('flutter.launchConfigurations', {}, { timeoutMs: 30000 })
    set(configs, found.configurations)
    set(configuration, found.selected ?? null)
    set(local, found.local === true)
    set(apps, await plugin.request('flutter.apps', {}, { timeoutMs: 30000 }))
  } catch (error) {
    fail(error)
  }
}

// Pressing the current entry again goes back to a plain `flutter run`.
const pickConfiguration = (name: string | null) =>
  guarded(async () => {
    const message = (await plugin.request('flutter.selectConfiguration', { name }, { timeoutMs: 30000 })).message
    void refreshConfigurations()
    return message
  })

const pickApp = (app: string, then: () => void) =>
  guarded(async () => {
    const message = (await plugin.request('flutter.selectApp', { app }, { timeoutMs: 30000 })).message
    void refreshConfigurations()
    then()
    return message
  })

const save = () =>
  guarded(async () => {
    const current = read(editing)
    if (!current) return
    const message = (await plugin.request('flutter.saveConfiguration', current, { timeoutMs: 30000 })).message
    set(editing, null)
    void refreshConfigurations()
    return message
  })

const change = (key: keyof Form) => (value: string) =>
  update(editing, (current) => current && { ...current, form: { ...current.form, [key]: value } })

function Editor() {
  const current = read(editing)
  if (!current) return null
  const { form } = current
  return (
    <Stack gap="xs">
      <Heading>{current.original === null ? 'New configuration' : `Edit ${current.original}`}</Heading>
      <Input label="Name" value={form.name} onChange={change('name')} />
      <Input label="Entry point" placeholder="lib/main.dart" value={form.program} onChange={change('program')} />
      <Input label="Flavor" value={form.flavor} onChange={change('flavor')} />
      <Textarea label="Dart defines (KEY=value per line)" rows={3} value={form.dartDefines} onChange={change('dartDefines')} />
      <Input label="Working folder (cwd)" placeholder="apps/mobile" value={form.cwd} onChange={change('cwd')} />
      <Textarea label="Environment (KEY=value per line)" rows={2} value={form.env} onChange={change('env')} />
      <Input label="Device id (empty: the selected device)" value={form.deviceId} onChange={change('deviceId')} />
      <Textarea label="Other arguments (one per line)" rows={2} value={form.args} onChange={change('args')} />
      <Text muted size="xs">Saving rewrites this entry of .vscode/launch.json. Comments inside the entry are lost.</Text>
      <Row gap="xs">
        <Button onPress={() => void save()}>Save</Button>
        <Button variant="ghost" onPress={() => set(editing, null)}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}

const describe = (c: LaunchConfiguration) =>
  [
    c.preCommand ? `runs: ${c.preCommand}` : '',
    c.cwd ? `in ${c.cwd}` : '',
    // Names only: values can be secrets.
    c.env ? `env: ${Object.keys(c.env).join(', ')}` : '',
    c.args.join(' ')
  ]
    .filter(Boolean)
    .join(' · ') || undefined

export const isEditing = (): boolean => read(editing) !== null
export const newConfiguration = (): void => set(editing, { original: null, form: EMPTY })

// Nothing to show for a single app without a launch.json, as most projects are.
export function Configurations({ onAppChange }: { onAppChange: () => void }) {
  const list = read(configs)
  const chosen = read(configuration)
  const projects = read(apps)
  const isLocal = read(local)
  if (read(editing)) return <Editor />
  if (!isLocal || (list.length === 0 && projects.apps.length < 2)) return null
  const current = list.find((c) => c.name === chosen)
  return (
    <Stack gap="xs">
      {projects.apps.length > 1 ? (
        <Select
          label="App"
          value={projects.selected ?? undefined}
          options={projects.apps.map((app) => ({ value: app, label: app === '.' ? 'Workspace root' : app }))}
          onChange={(app: string) => void pickApp(app, onAppChange)}
        />
      ) : null}
      <Row justify="between">
        <Heading>Configuration</Heading>
        <Row gap="xs">
          {current ? (
            <IconButton icon="edit" label="Edit configuration" onPress={() => set(editing, { original: current.name, form: current.form })} />
          ) : null}
          <IconButton icon="add" label="New configuration" onPress={newConfiguration} />
        </Row>
      </Row>
      {list.length === 0 ? (
        <Text muted>No launch.json configurations</Text>
      ) : (
        <List label="Launch configurations">
          {list.map((c) => (
            <ListItem
              key={c.name}
              icon="play"
              title={c.name}
              description={describe(c)}
              current={c.name === chosen}
              onPress={() => void pickConfiguration(c.name === chosen ? null : c.name)}
            />
          ))}
        </List>
      )}
    </Stack>
  )
}
