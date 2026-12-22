// The widget tree of the running app; pressing a widget opens its source.
import { atom, Button, Stack, Text, Tree, plugin, read, set } from 'orca'
import { ask, guarded } from './common'

type Node = { key: string; label: string; description?: string; children?: Node[] }

const widgets = atom<Node[]>([])

const refreshWidgets = () =>
  guarded(async () => {
    set(widgets, (await plugin.request('flutter.widgets', {}, { timeoutMs: 30000 })).items)
  })

export function Widgets() {
  const items = read(widgets)
  return (
    <Stack gap="xs">
      <Button variant="ghost" onPress={() => void refreshWidgets()}>
        {items.length ? 'Refresh tree' : 'Load tree'}
      </Button>
      {items.length ? (
        <Tree label="Widgets" items={items} onSelect={({ key }: { key: string }) => void ask('flutter.openWidget', { key })} />
      ) : (
        <Text muted>Needs a debug run</Text>
      )}
    </Stack>
  )
}
