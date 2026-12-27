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
    return found.problems.length === 0 ? '未发现问题。' : `${found.problems.length} 个问题。`
  })

function ProblemList() {
  const list = read(problems)
  if (list === null) return null
  return (
    <List label="问题">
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
      <List label="问题工具">
        <ListItem icon="search" title="分析" onPress={() => void analyze()} />
        <ListItem icon="wrench" title="Dart 修复" onPress={() => void act('fixApply')} />
        <ListItem icon="code" title="Dart 格式化" onPress={() => void act('format')} />
      </List>
      <ProblemList />
    </Stack>
  )
}
