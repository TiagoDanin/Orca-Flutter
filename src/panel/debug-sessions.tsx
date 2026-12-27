// The run of the focused workspace, with its reload, restart and stop buttons.
import { Heading, IconButton, List, ListItem, Row, Stack, Text, read } from 'orca'
import { act } from './common'
import { session } from './snapshot'

export function DebugSessions() {
  const current = read(session)
  return (
    <Stack gap="xs">
      <Heading>调试会话</Heading>
      {current ? (
        <>
          <List label="调试会话">
            <ListItem icon="bug" title={current.title} description={current.device ?? undefined} current />
          </List>
          <Row gap="xs">
            <IconButton icon="zap" label="热重载" onPress={() => void act('hotReload')} />
            <IconButton icon="refresh" label="热重启" onPress={() => void act('hotRestart')} />
            <IconButton icon="stop" label="停止" onPress={() => void act('stop')} />
          </Row>
        </>
      ) : (
        <Text muted>没有调试会话</Text>
      )}
    </Stack>
  )
}
