// The tree of the last `flutter test --machine` run, failed reruns and line coverage.
import { atom, Button, Heading, List, ListItem, Row, Spinner, Stack, Switch, Text, Tree, plugin, read, set } from 'orca'
import { ask, fail, guarded } from './common'

type Node = { key: string; label: string; description?: string; icon?: string; children?: Node[] }
type Tests = {
  running: boolean
  tree: Node[]
  summary: { passed: number; failed: number; skipped: number }
  coverage: { percent: number; files: { file: string; path: string; percent: number }[] } | null
  error: string | null
}

const tests = atom<Tests>({ running: false, tree: [], summary: { passed: 0, failed: 0, skipped: 0 }, coverage: null, error: null })
const coverage = atom(false)

export const applyTests = (state: Tests): void => set(tests, state)

export async function refreshTests(): Promise<void> {
  try {
    applyTests(await plugin.request('flutter.testState', {}, { timeoutMs: 30000 }))
  } catch (error) {
    fail(error)
  }
}

// The tree row last pressed: Run and Open act on it.
const picked = atom<string | null>(null)

const run = (options: { onlyFailed?: boolean; key?: string }) =>
  guarded(async () => {
    await plugin.request('flutter.runTests', { ...options, coverage: read(coverage) }, { timeoutMs: 60000 })
  })

const labelOf = (nodes: Node[], key: string): string | null => {
  for (const node of nodes) {
    const found = node.key === key ? node.label : labelOf(node.children ?? [], key)
    if (found !== null) return found
  }
  return null
}

const cancel = () => ask('flutter.cancelTests')

const open = (key: string) => ask('flutter.openTest', { key })

const openCovered = (path: string) => ask('flutter.openFile', { path })

export function Tests() {
  const state = read(tests)
  const { passed, failed, skipped } = state.summary
  const key = read(picked)
  const label = key === null ? null : labelOf(state.tree, key)
  return (
    <Stack gap="xs">
      <Row gap="xs">
        {state.running ? (
          <Button onPress={() => void cancel()}>取消</Button>
        ) : (
          <>
            <Button onPress={() => void run({})}>运行全部</Button>
            <Button variant="ghost" disabled={failed === 0} onPress={() => void run({ onlyFailed: true })}>
              运行失败项
            </Button>
          </>
        )}
      </Row>
      <Switch label="收集覆盖率" checked={read(coverage)} onChange={(on: boolean) => set(coverage, on)} />
      {state.running ? <Spinner label="正在运行测试" /> : null}
      {state.error ? <Text tone="danger">{state.error}</Text> : null}
      {passed + failed + skipped > 0 ? (
        <Text tone={failed > 0 ? 'danger' : 'success'}>
          {`${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`}
        </Text>
      ) : null}
      {key !== null && label !== null ? (
        <Stack gap="xs">
          <Text size="xs" truncate>{label}</Text>
          <Row gap="xs">
            <Button size="sm" icon="play" disabled={state.running} onPress={() => void run({ key })}>运行此项</Button>
            <Button size="sm" variant="ghost" onPress={() => void open(key)}>打开文件</Button>
          </Row>
        </Stack>
      ) : null}
      {state.tree.length > 0 ? (
        <Tree label="测试" items={state.tree} selected={key ?? undefined} onSelect={(event: { key: string }) => set(picked, event.key)} />
      ) : (
        <Text muted>test/ 下没有 *_test.dart 文件</Text>
      )}
      {state.coverage ? (
        <>
          <Heading>{`覆盖率 ${state.coverage.percent}%`}</Heading>
          <List label="按文件的覆盖率">
            {state.coverage.files.map((f) => (
              <ListItem key={f.path} icon="file-text" title={f.file} description={`${f.percent}%`} onPress={() => void openCovered(f.path)} />
            ))}
          </List>
        </>
      ) : null}
    </Stack>
  )
}
