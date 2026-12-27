// Flutter versions through FVM: installed, released, and use, install or remove one.
import { atom, Button, IconButton, Input, List, ListItem, Row, Stack, Text, plugin, read, set } from 'orca'
import { ask, guarded } from './common'

type Fvm = { available: boolean; installed: { name: string }[]; releases: { version: string; channel: string }[] }

const fvm = atom<Fvm | null>(null)
const version = atom('')

const refreshFvm = (releases: boolean) =>
  guarded(async () => {
    set(fvm, await plugin.request('flutter.fvm', { releases }, { timeoutMs: 120000 }))
  })

const run = (action: string) => ask('flutter.fvmAction', { action, version: read(version) })

export function FlutterVersions() {
  const state = read(fvm)
  const typed = read(version)
  return (
    <Stack gap="xs">
      <Row gap="xs">
        <Button variant="ghost" onPress={() => void refreshFvm(false)}>
          已安装
        </Button>
        <Button variant="ghost" onPress={() => void refreshFvm(true)}>
          发布版本
        </Button>
      </Row>
      {state && !state.available ? <Text muted>在 PATH 中未找到 FVM（https://fvm.app）</Text> : null}
      <Input label="版本或频道" placeholder="stable" value={typed} onChange={(v: string) => set(version, v)} />
      <Row gap="xs">
        <Button onPress={() => void run('use')}>使用</Button>
        <Button variant="ghost" onPress={() => void run('install')}>
          安装
        </Button>
        <IconButton icon="delete" label="移除该版本" onPress={() => void run('remove')} />
      </Row>
      {state?.installed.length ? (
        <List label="已安装的 SDK">
          {state.installed.map((v) => (
            <ListItem key={v.name} icon="package" title={v.name} current={v.name === typed} onPress={() => set(version, v.name)} />
          ))}
        </List>
      ) : null}
      {state?.releases.length ? (
        <List label="Flutter 发布版本">
          {state.releases.map((r) => (
            <ListItem key={`${r.channel}:${r.version}`} icon="download" title={r.version} description={r.channel} current={r.version === typed} onPress={() => set(version, r.version)} />
          ))}
        </List>
      ) : null}
    </Stack>
  )
}
