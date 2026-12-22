// `dart analyze` as a list; pressing a problem opens its file.
import { atom, List, ListItem, Stack, plugin, read, set } from 'orca'
import { act, ask, guarded } from './common'

type Problem = { severity: string; file: string; line: number; message: string; display: string }

const problems = atom<Problem[] | null>(null)

const analyze = () =>
  guarded(async () => {
    set(problems, null)
    const found = await plugin.request('flutter.analyze', {}, { timeoutMs: 120000 })
    set(problems, found.problems)
    return found.problems.length === 0 ? 'No problems found.' : `${found.problems.length} problems.`
  })

function ProblemList() {
  const list = read(problems)
  if (list === null) return null
  return (
    <List label="Problems">
      {list.slice(0, 50).map((p, i) => (
        <ListItem
          key={`${p.file}:${p.line}:${i}`}
          icon={p.severity === 'error' ? 'error' : p.severity === 'warning' ? 'warning' : 'info'}
          title={p.message}
          description={`${p.display}:${p.line}`}
          onPress={() => void ask('flutter.openFile', { path: p.file })}
        />
      ))}
    </List>
  )
}

export function Problems() {
  return (
    <Stack gap="xs">
      <List label="Problem tools">
        <ListItem icon="search" title="Analyze" onPress={() => void analyze()} />
        <ListItem icon="wrench" title="Dart Fix" onPress={() => void act('fixApply')} />
        <ListItem icon="code" title="Dart Format" onPress={() => void act('format')} />
      </List>
      <ProblemList />
    </Stack>
  )
}
