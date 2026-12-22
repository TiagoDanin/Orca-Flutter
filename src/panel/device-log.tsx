// The log of the selected device, posted by the worker while it runs.
import { atom, Button, CodeView, Row, Stack, Switch, Text, read, set } from 'orca'
import { ask } from './common'

type Log = { running: boolean; device: string | null; lines: string[] }

const log = atom<Log>({ running: false, device: null, lines: [] })
const errorsOnly = atom(true)

export const applyLog = (state: Log): void => set(log, state)

export function DeviceLog() {
  const state = read(log)
  return (
    <Stack gap="xs">
      <Switch label="Errors only" checked={read(errorsOnly)} onChange={(on: boolean) => set(errorsOnly, on)} />
      <Row gap="xs">
        <Button onPress={() => void ask('flutter.startLog', { errors: read(errorsOnly) })}>{state.running ? 'Restart' : 'Start'}</Button>
        {state.running ? (
          <Button variant="ghost" onPress={() => void ask('flutter.stopLog')}>
            Stop
          </Button>
        ) : null}
      </Row>
      <Text muted size="xs">{state.device ? `${state.device}: last ${state.lines.length} lines` : 'Android devices and iOS simulators'}</Text>
      {state.lines.length ? <CodeView label="Device log" code={state.lines.join('\n').slice(-60000)} maxHeight={320} /> : null}
    </Stack>
  )
}
