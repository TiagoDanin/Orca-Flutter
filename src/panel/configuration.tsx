// The launch configurations of .vscode/launch.json, the app of a monorepo, and the editor of an entry.
import { atom, Button, Heading, IconButton, Input, List, ListItem, Row, Select, Stack, Text, Textarea, plugin, read, set, update } from 'orca'
import { fail, guarded } from './common'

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
      <Heading>{current.original === null ? '新建配置' : `编辑 ${current.original}`}</Heading>
      <Input label="名称" value={form.name} onChange={change('name')} />
      <Input label="入口文件" placeholder="lib/main.dart" value={form.program} onChange={change('program')} />
      <Input label="构建变体（Flavor）" value={form.flavor} onChange={change('flavor')} />
      <Textarea label="Dart 定义（每行 KEY=value）" rows={3} value={form.dartDefines} onChange={change('dartDefines')} />
      <Input label="工作目录（cwd）" placeholder="apps/mobile" value={form.cwd} onChange={change('cwd')} />
      <Textarea label="环境变量（每行 KEY=value）" rows={2} value={form.env} onChange={change('env')} />
      <Input label="设备 ID（留空：使用选中的设备）" value={form.deviceId} onChange={change('deviceId')} />
      <Textarea label="其他参数（每行一个）" rows={2} value={form.args} onChange={change('args')} />
      <Text muted size="xs">保存会重写 .vscode/launch.json 中的该条目，条目内的注释会丢失。</Text>
      <Row gap="xs">
        <Button onPress={() => void save()}>保存</Button>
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
          label="应用"
          value={projects.selected ?? undefined}
          options={projects.apps.map((app) => ({ value: app, label: app === '.' ? '工作区根目录' : app }))}
          onChange={(app: string) => void pickApp(app, onAppChange)}
        />
      ) : null}
      <Row justify="between">
        <Heading>配置</Heading>
        <Row gap="xs">
          {current ? (
            <IconButton icon="edit" label="编辑配置" onPress={() => set(editing, { original: current.name, form: current.form })} />
          ) : null}
          <IconButton icon="add" label="新建配置" onPress={newConfiguration} />
        </Row>
      </Row>
      {list.length === 0 ? (
        <Text muted>没有 launch.json 配置</Text>
      ) : (
        <List label="启动配置">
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
