// What the panel asks of the running app through its VM service: debug toggles, the widget tree and its uris.
import { fileURLToPath } from 'node:url'
import { copyToClipboard } from '../core/clipboard.mjs'
import { cancelInspect, toggle, widgetTree } from './vm-service.mjs'

export function createRunningApp({ workspace, runs, devTools }) {
  let widgetLocations = new Map()

  // Flutter service extensions (repaint rainbow, slow animations...) have no key in `flutter run`, so they go
  // through the VM service like Dart-Code does.
  async function toggleExtension(name) {
    const uri = (await runs.focusedRun())?.links.vmService
    if (!uri) throw new Error('Nothing is running. Run the app first.')
    if (name === 'cancelInspectWidget') {
      await cancelInspect(uri)
      return 'Widget inspection off'
    }
    return `${name}: ${await toggle(uri, name)}`
  }

  async function widgets() {
    const run = await runs.focusedRun()
    if (!run?.links.vmService) throw new Error('Run the app in debug mode first')
    const { items, locations } = await widgetTree(run.links.vmService, run.root ?? '')
    widgetLocations = locations
    return { items }
  }

  async function openWidget(key) {
    const at = widgetLocations.get(key)
    if (!at?.file.startsWith('file:')) throw new Error('That widget has no source in this workspace')
    return workspace.openFile(fileURLToPath(at.file))
  }

  async function copyVmServiceUri() {
    const uri = (await runs.focusedRun())?.links.vmService
    if (!uri) throw new Error('No VM service. Run the app first.')
    await copyToClipboard(uri)
    return `Copied ${uri}`
  }

  async function copyDtdUri() {
    const { uri } = (await devTools.ensure()).dtd
    await copyToClipboard(uri)
    return `Copied ${uri}`
  }

  return { toggleExtension, widgets, openWidget, copyVmServiceUri, copyDtdUri }
}
