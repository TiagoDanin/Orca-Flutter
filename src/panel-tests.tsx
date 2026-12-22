// The Tests tab: the tree of the last `flutter test --machine` run, failed reruns and line coverage.
import { atom, Button, Heading, List, ListItem, Row, Spinner, Stack, Switch, Text, Tree, plugin, read, set } from 'orca'
import { fail, guarded } from './panel-common'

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

const cancel = () => guarded(async () => (await plugin.request('flutter.cancelTests', {})).message)

const open = (key: string) => guarded(async () => (await plugin.request('flutter.openTest', { key })).message)

const openCovered = (path: string) =>
  guarded(async () => (await plugin.request('flutter.openFile', { path })).message)

export function Tests() {
  const state = read(tests)
  const { passed, failed, skipped } = state.summary
  const key = read(picked)
  const label = key === null ? null : labelOf(state.tree, key)
  return (
    <Stack gap="xs">
      <Row gap="xs">
        {state.running ? (
          <Button onPress={() => void cancel()}>Cancel</Button>
        ) : (
          <>
            <Button onPress={() => void run({})}>Run all</Button>
            <Button variant="ghost" disabled={failed === 0} onPress={() => void run({ onlyFailed: true })}>
              Run failed
            </Button>
          </>
        )}
      </Row>
      <Switch label="Collect coverage" checked={read(coverage)} onChange={(on: boolean) => set(coverage, on)} />
      {state.running ? <Spinner label="Running tests" /> : null}
      {state.error ? <Text tone="danger">{state.error}</Text> : null}
      {passed + failed + skipped > 0 ? (
        <Text tone={failed > 0 ? 'danger' : 'success'}>
          {`${passed} passed · ${failed} failed · ${skipped} skipped`}
        </Text>
      ) : null}
      {key !== null && label !== null ? (
        <Stack gap="xs">
          <Text size="xs" truncate>{label}</Text>
          <Row gap="xs">
            <Button size="sm" icon="play" disabled={state.running} onPress={() => void run({ key })}>Run this</Button>
            <Button size="sm" variant="ghost" onPress={() => void open(key)}>Open file</Button>
          </Row>
        </Stack>
      ) : null}
      {state.tree.length > 0 ? (
        <Tree label="Tests" items={state.tree} selected={key ?? undefined} onSelect={(event: { key: string }) => set(picked, event.key)} />
      ) : (
        <Text muted>No *_test.dart files under test/</Text>
      )}
      {state.coverage ? (
        <>
          <Heading>{`Coverage ${state.coverage.percent}%`}</Heading>
          <List label="Coverage by file">
            {state.coverage.files.map((f) => (
              <ListItem key={f.path} icon="file-text" title={f.file} description={`${f.percent}%`} onPress={() => void openCovered(f.path)} />
            ))}
          </List>
        </>
      ) : null}
    </Stack>
  )
}
