// Dart-Code widget_preview_server.ts: the preview is served by `flutter widget-preview start --machine --web-server`
// wired to the same DTD and DevTools server, and shown in a view instead of Chrome.
import { spawn } from 'node:child_process'
import { openOrcaTab } from '../core/orca-tabs.mjs'
import { killTree } from '../core/processes.mjs'

// The url in the `widget_preview.started` event, printed among the build output.
function startedUrl(child) {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('The widget preview did not start in 3 minutes')), 180_000)
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      let at
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).trim()
        buffer = buffer.slice(at + 1)
        try {
          for (const event of JSON.parse(line)) {
            if (event.event === 'widget_preview.started' && typeof event.params?.url === 'string') {
              clearTimeout(timer)
              resolve(event.params.url)
            }
          }
        } catch {
          // build output, not an event
        }
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`flutter widget-preview exited with code ${code}`))
    })
  })
}

export function createWidgetPreview({ workspace, devTools, pids }) {
  let preview = null // { child, url, root }

  async function open() {
    if (preview && preview.child.exitCode === null) {
      await openOrcaTab(preview.url, { worktree: preview.root, title: 'Flutter Widget Preview' })
      return 'Opened the widget preview'
    }
    const ws = await workspace.focused()
    const t = await devTools.ensure()
    const args = `widget-preview start --machine --web-server --dtd-url ${t.dtd.uri} --devtools-server-address ${t.baseUrl}`
    const child = spawn(`${ws.flutter} ${args}`, { cwd: ws.path, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    await pids.add(child.pid)
    const url = await startedUrl(child).catch((error) => {
      killTree(child.pid)
      throw error
    })
    preview = { child, url, root: ws.path }
    await openOrcaTab(url, { worktree: ws.path, title: 'Flutter Widget Preview' })
    return 'Opened the widget preview'
  }

  function dispose() {
    if (preview) killTree(preview.child.pid)
  }

  return { open, dispose }
}
