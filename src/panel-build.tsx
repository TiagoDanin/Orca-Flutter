// The Build tab: `flutter build` for the targets the app and this machine support, in a terminal.
import { atom, List, ListItem, RadioGroup, Stack, Text, plugin, read, set } from 'orca'
import { fail, guarded } from './panel-common'
import { configuration } from './panel-configuration'

const targets = atom<{ id: string; title: string }[]>([])
const mode = atom('release')

export async function refreshBuildTargets(): Promise<void> {
  try {
    set(targets, (await plugin.request('flutter.buildTargets', {}, { timeoutMs: 30000 })).targets)
  } catch (error) {
    fail(error)
  }
}

const build = (target: string) =>
  guarded(async () => (await plugin.request('flutter.build', { target, mode: read(mode) }, { timeoutMs: 60000 })).message)

export function Build() {
  const list = read(targets)
  const chosen = read(configuration)
  return (
    <Stack gap="xs">
      <Text muted size="xs">{chosen ? `Uses the configuration ${chosen}` : 'No launch configuration selected'}</Text>
      <RadioGroup
        label="Mode"
        orientation="horizontal"
        value={read(mode)}
        options={[
          { value: 'release', label: 'Release' },
          { value: 'profile', label: 'Profile' },
          { value: 'debug', label: 'Debug' }
        ]}
        onChange={(value: string) => set(mode, value)}
      />
      {list.length === 0 ? <Text muted>No platform folder to build for</Text> : null}
      <List label="Build targets">
        {list.map((t) => (
          <ListItem key={t.id} icon="package" title={t.title} onPress={() => void build(t.id)} />
        ))}
      </List>
    </Stack>
  )
}
