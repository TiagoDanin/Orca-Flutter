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
      <Switch label="仅错误" checked={read(errorsOnly)} onChange={(on: boolean) => set(errorsOnly, on)} />
      <Row gap="xs">
        <Button onPress={() => void ask('flutter.startLog', { errors: read(errorsOnly) })}>{state.running ? '重启' : '开始'}</Button>
        {state.running ? (
          <Button variant="ghost" onPress={() => void ask('flutter.stopLog')}>
            停止
          </Button>
        ) : null}
      </Row>
      <Text muted size="xs">{state.device ? `${state.device}：最近 ${state.lines.length} 行` : 'Android 设备与 iOS 模拟器'}</Text>
      {state.lines.length ? <CodeView label="设备日志" code={state.lines.join('\n').slice(-60000)} maxHeight={320} /> : null}
    </Stack>
  )
}
