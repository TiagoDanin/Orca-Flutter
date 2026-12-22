// The run of the focused workspace, with its reload, restart and stop buttons.
import { Heading, IconButton, List, ListItem, Row, Stack, Text, read } from 'orca'
import { act } from './common'
import { session } from './snapshot'

export function DebugSessions() {
  const current = read(session)
  return (
    <Stack gap="xs">
      <Heading>Debug Sessions</Heading>
      {current ? (
        <>
          <List label="Debug sessions">
            <ListItem icon="bug" title={current.title} description={current.device ?? undefined} current />
          </List>
          <Row gap="xs">
            <IconButton icon="zap" label="Hot Reload" onPress={() => void act('hotReload')} />
            <IconButton icon="refresh" label="Hot Restart" onPress={() => void act('hotRestart')} />
            <IconButton icon="stop" label="Stop" onPress={() => void act('stop')} />
          </Row>
        </>
      ) : (
        <Text muted>No debug sessions</Text>
      )}
    </Stack>
  )
}
