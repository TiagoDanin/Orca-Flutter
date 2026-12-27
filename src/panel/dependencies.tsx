// The app's packages with their latest versions; Upgrade and Remove act on the one last pressed.
import { atom, Button, List, ListItem, Row, Stack, Text, plugin, read, set } from 'orca'
import { ask, guarded } from './common'

type Dependency = { name: string; kind: string; current: string | null; upgradable: string | null; latest: string | null; discontinued: boolean }

const dependencies = atom<Dependency[] | null>(null)
const picked = atom<string | null>(null)

const refreshDependencies = () =>
  guarded(async () => {
    set(dependencies, (await plugin.request('flutter.dependencies', {}, { timeoutMs: 120000 })).packages)
  })

function PackageActions({ p }: { p: Dependency }) {
  const major = p.latest !== null && p.latest !== p.upgradable
  return (
    <Row gap="xs">
      <Text size="xs">{p.name}</Text>
      <Button size="sm" disabled={p.current === p.latest} onPress={() => void ask('flutter.upgradeDependency', { name: p.name, major })}>
        升级
      </Button>
      <Button size="sm" variant="outline" tone="danger" onPress={() => void ask('flutter.removeDependency', { name: p.name })}>
        移除
      </Button>
    </Row>
  )
}

export function Dependencies() {
  const list = read(dependencies)
  const chosen = list?.find((p) => p.name === read(picked))
  return (
    <Stack gap="xs">
      <Button variant="ghost" onPress={() => void refreshDependencies()}>
        {list ? '刷新' : '加载依赖'}
      </Button>
      {list?.length === 0 ? <Text muted>没有依赖</Text> : null}
      {chosen ? <PackageActions p={chosen} /> : null}
      {list?.length ? (
        <List label="依赖">
          {list.map((p) => {
            const outdated = p.latest !== null && p.current !== p.latest
            return (
              <ListItem
                key={p.name}
                icon={p.discontinued ? 'warning' : outdated ? 'upload' : 'check'}
                title={p.name}
                description={[
                  p.current ?? '未解析',
                  outdated ? `→ ${p.latest}` : '',
                  p.kind === 'dev' ? '开发依赖' : '',
                  p.discontinued ? '已停更' : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
                current={p.name === chosen?.name}
                onPress={() => set(picked, p.name)}
              />
            )
          })}
        </List>
      ) : null}
    </Stack>
  )
}
