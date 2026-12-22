// DevTools pages and the DevTools extensions of the project's packages.
import { Grid, Heading, IconButton, List, ListItem, Row, Stack, read } from 'orca'
import { act, ask } from './common'
import { project } from './devices'
import { session } from './snapshot'

// DevTools routes in the order of the Dart-Code sidebar (mirrored in src/worker/devtools/pages.mjs).
// `needsSession`: greyed while nothing runs, as in the original.
const DEVTOOLS_PAGES: { id: string; title: string; icon: string; needsSession?: boolean }[] = [
  { id: 'inspector', title: 'Flutter Inspector', icon: 'search', needsSession: true },
  { id: 'performance', title: 'Performance', icon: 'activity' },
  { id: 'cpu-profiler', title: 'CPU Profiler', icon: 'gauge' },
  { id: 'memory', title: 'Memory', icon: 'database' },
  { id: 'network', title: 'Network', icon: 'globe' },
  { id: 'logging', title: 'Logging', icon: 'file-text', needsSession: true },
  { id: 'app-size', title: 'App Size', icon: 'package' },
  { id: 'deep-links', title: 'Deep Links', icon: 'link' },
  { id: 'dtd', title: 'DTD Tools', icon: 'settings' }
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
        <IconButton icon="open-external" label="Open DevTools in the browser" onPress={() => void act('openDevTools')} />
      </Row>
      <Grid columns={2} gap="xs">
        {[0, 1].map((column) => (
          <List key={column} label={column === 0 ? 'DevTools pages' : 'More DevTools pages'}>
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
          <Heading>DevTools Extensions</Heading>
          <List label="DevTools extensions">
            {extensions.map((name) => (
              <ListItem key={name} icon="puzzle" title={name} disabled={!running} onPress={() => void openPage(`${name}_ext`)} />
            ))}
          </List>
        </>
      ) : null}
    </Stack>
  )
}
