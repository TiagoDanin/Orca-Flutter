// `flutter build` for the targets the app and this machine support, in a terminal.
import { atom, List, ListItem, RadioGroup, Stack, Text, plugin, read, set } from 'orca'
import { ask, fail } from './common'
import { configuration } from './configuration'

const targets = atom<{ id: string; title: string }[]>([])
const mode = atom('release')

export async function refreshBuildTargets(): Promise<void> {
  try {
    set(targets, (await plugin.request('flutter.buildTargets', {}, { timeoutMs: 30000 })).targets)
  } catch (error) {
    fail(error)
  }
}

const build = (target: string) => ask('flutter.build', { target, mode: read(mode) }, 60000)

export function Build() {
  const list = read(targets)
  const chosen = read(configuration)
  return (
    <Stack gap="xs">
      <Text muted size="xs">{chosen ? `使用配置 ${chosen}` : '未选择启动配置'}</Text>
      <RadioGroup
        label="模式"
        orientation="horizontal"
        value={read(mode)}
        options={[
          { value: 'release', label: '发布' },
          { value: 'profile', label: '性能' },
          { value: 'debug', label: '调试' }
        ]}
        onChange={(value: string) => set(mode, value)}
      />
      {list.length === 0 ? <Text muted>没有可构建的平台目录</Text> : null}
      <List label="构建目标">
        {list.map((t) => (
          <ListItem key={t.id} icon="package" title={t.title} onPress={() => void build(t.id)} />
        ))}
      </List>
    </Stack>
  )
}
