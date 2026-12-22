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
          Installed
        </Button>
        <Button variant="ghost" onPress={() => void refreshFvm(true)}>
          Releases
        </Button>
      </Row>
      {state && !state.available ? <Text muted>FVM was not found on PATH (https://fvm.app)</Text> : null}
      <Input label="Version or channel" placeholder="stable" value={typed} onChange={(v: string) => set(version, v)} />
      <Row gap="xs">
        <Button onPress={() => void run('use')}>Use</Button>
        <Button variant="ghost" onPress={() => void run('install')}>
          Install
        </Button>
        <IconButton icon="delete" label="Remove this version" onPress={() => void run('remove')} />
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
