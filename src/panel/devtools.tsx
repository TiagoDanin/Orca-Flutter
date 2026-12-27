// DevTools pages and the DevTools extensions of the project's packages.
import { Grid, Heading, IconButton, List, ListItem, Row, Stack, read } from 'orca'
import { act, ask } from './common'
import { project } from './devices'
import { session } from './snapshot'

// DevTools routes in the order of the Dart-Code sidebar (mirrored in src/worker/devtools/pages.mjs).
// `needsSession`: greyed while nothing runs, as in the original.
const DEVTOOLS_PAGES: { id: string; title: string; icon: string; needsSession?: boolean }[] = [
  { id: 'inspector', title: 'Flutter 检查器', icon: 'search', needsSession: true },
  { id: 'performance', title: '性能', icon: 'activity' },
  { id: 'cpu-profiler', title: 'CPU 分析器', icon: 'gauge' },
  { id: 'memory', title: '内存', icon: 'database' },
  { id: 'network', title: '网络', icon: 'globe' },
  { id: 'logging', title: '日志', icon: 'file-text', needsSession: true },
  { id: 'app-size', title: '应用体积', icon: 'package' },
  { id: 'deep-links', title: '深层链接', icon: 'link' },
  { id: 'dtd', title: 'DTD 工具', icon: 'settings' }
]

// A DevTools page opens in a browser tab inside Orca, connected to the running app.
const openPage = (page: string) => ask('flutter.openDevToolsPage', { page }, 60000)

export function DevTools() {
  const running = read(session) !== null
  const { extensions } = read(project)
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Heading>DevTools</Heading>
        <IconButton icon="open-external" label="在浏览器中打开 DevTools" onPress={() => void act('openDevTools')} />
      </Row>
      <Grid columns={2} gap="xs">
        {[0, 1].map((column) => (
          <List key={column} label={column === 0 ? 'DevTools 页面' : '更多 DevTools 页面'}>
            {DEVTOOLS_PAGES.filter((_, i) => i % 2 === column).map((p) => (
              <ListItem
                key={p.id}
                icon={p.icon}
                title={p.title}
                disabled={p.needsSession && !running}
                onPress={() => void openPage(p.id)}
              />
            ))}
          </List>
        ))}
      </Grid>
      {extensions.length > 0 ? (
        <>
          <Heading>DevTools 扩展</Heading>
          <List label="DevTools 扩展">
            {extensions.map((name) => (
              <ListItem key={name} icon="puzzle" title={name} disabled={!running} onPress={() => void openPage(`${name}_ext`)} />
            ))}
          </List>
        </>
      ) : null}
    </Stack>
  )
}
