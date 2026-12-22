// The panel's Tests section: the runner applied to the focused workspace and its selected app.
import { createTestRunner } from './test-runner.mjs'

export function createTests({ orca, workspace, app, runs }) {
  // Tests run in the worker so the panel can show the tree; one run per workspace.
  const runner = createTestRunner({
    onUpdate: (workspaceId, state) => {
      if (workspaceId === runs.focusedId()) orca.panels.post('flutter.tests', state)
    }
  })

  async function state() {
    const { ws, dir } = await app.context()
    runs.focus(ws.id)
    return runner.state(ws.id, dir)
  }

  async function run({ onlyFailed = false, coverage = false, key = null } = {}) {
    const { ws, dir, flutter } = await app.context()
    if (!dir) throw new Error('This needs a local workspace')
    runs.focus(ws.id)
    return runner.run(ws.id, { flutter, dir, onlyFailed: onlyFailed === true, coverage: coverage === true, key: typeof key === 'string' ? key : null })
  }

  async function open(key) {
    const { ws, dir } = await app.context()
    const file = typeof key === 'string' ? runner.fileOf(ws.id, key, dir) : null
    if (!file) throw new Error('That test is no longer listed')
    return workspace.openFile(file)
  }

  async function cancel() {
    runner.cancel((await workspace.focused()).id)
    return 'Tests cancelled'
  }

  return { state, run, open, cancel, dispose: runner.dispose }
}
