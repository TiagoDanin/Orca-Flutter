// Format, hot reload and gen-l10n on save. Runs on an explicit save from an editor tab (not autosave), before the
// file is written.
import { dirname } from 'node:path'
import { runIn } from './core/processes.mjs'
import { formatDart } from './project/format.mjs'
import { localizationProject } from './project/l10n.mjs'

// Waits for the write to land.
const WRITE_DELAY_MS = 700

export function handleSaves(orca, { workspace, runs }) {
  const reloadTimers = new Map() // one per workspace, so a save in one does not cancel another's reload
  const l10nTimers = new Map() // one per project, so saving several .arb files generates once

  // Restarts the timer of `key`, so only the last save of a burst runs `work`.
  const later = (timers, key, work) => {
    clearTimeout(timers.get(key))
    timers.set(key, setTimeout(work, WRITE_DELAY_MS))
  }

  async function generateLocalizations(path) {
    if ((await orca.settings.get('generateLocalizationsOnSave')) !== true) return
    const dir = localizationProject(path)
    if (!dir) return
    later(l10nTimers, dir, async () => {
      try {
        const { flutter } = await workspace.sdkFor(dir)
        await runIn(dir, `${flutter} gen-l10n`, { timeout: 120_000 })
      } catch (error) {
        const body = String(error?.stderr || error?.message || error).trim().slice(0, 200)
        await orca.host.call('notifications.show', { title: 'Flutter: gen-l10n failed', body }).catch((e) => orca.log(String(e?.message ?? e)))
      }
    })
  }

  // The formatted text, or null when there is nothing to change.
  async function format(event) {
    if ((await orca.settings.get('formatOnSave')) !== true) return null
    const file = await workspace.absolutePath(event)
    if (!file) return null
    const dir = dirname(file)
    const text = await formatDart((await workspace.sdkFor(dir)).dart, event.text, dir)
    return text === event.text ? null : text
  }

  orca.hooks.on('editor.save.before', async (event, next) => {
    if (event.path.endsWith('.arb')) {
      const file = await workspace.absolutePath(event)
      if (file) await generateLocalizations(file)
      return
    }
    if (!event.path.endsWith('.dart')) return
    // Bound to the run that exists now; nothing happens when no run is active.
    const reload = runs.reloadForSave(event)
    const text = await format(event)
    const result = text === null ? undefined : next({ ...event, text })
    if (reload && (await orca.settings.get('hotReloadOnSave')) !== false) {
      later(reloadTimers, event.workspaceId, () => {
        reload().catch((e) => orca.log(String(e?.message ?? e)))
      })
    }
    return result
  })
}
