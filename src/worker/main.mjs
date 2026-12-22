// Entry of the worker: connects the session to Orca's commands, panel, events, hooks and status bar.
import { createActions } from './actions.mjs'
import { handlePanelRequests } from './panel-requests.mjs'
import { handleSaves } from './save-hook.mjs'
import { createSession } from './session.mjs'

const STATES = {
  idle: { label: 'Idle', tone: 'neutral' },
  starting: { label: 'Starting', tone: 'warning' },
  running: { label: 'Running', tone: 'success' },
  reloading: { label: 'Reloading', tone: 'warning' },
  restarting: { label: 'Restarting', tone: 'warning' }
}

export default async function activate(orca) {
  const session = createSession(orca, changed)

  function changed() {
    const snapshot = session.snapshot()
    const { label, tone } = STATES[snapshot.state]
    const update = (params) => orca.host.call('statusBar.update', params).catch((e) => orca.log(String(e?.message ?? e)))
    void update({ id: 'device', text: snapshot.device?.name ?? 'No device' })
    void update({ id: 'state', text: `Flutter: ${label}`, tone })
    orca.panels.post('flutter.state', snapshot)
  }

  const actions = createActions(session)
  for (const [id, action] of Object.entries(actions)) orca.commands.register(`flutter.${id}`, action)
  handlePanelRequests(orca, session, actions)
  handleSaves(orca, session)

  // The panel lists devices and projects of the focused workspace, so it reloads them when another gets focus.
  // The event also fires when terminals open or close, and the first one is the current context.
  let focusedId
  orca.events.on('workspace.changed', ({ context }) => {
    const id = context?.workspaceId ?? null
    session.runs.focus(id)
    if (focusedId !== undefined && id !== focusedId) orca.panels.post('flutter.workspace', {})
    focusedId = id
  })

  process.on('exit', () => session.dispose())
  await session.init()
  setInterval(() => void session.runs.tick(), 2000)
}
