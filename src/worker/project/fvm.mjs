// Flutter versions through FVM (https://fvm.app): installed, released, and switching between them.
import { jsonFrom, runIn } from '../core/processes.mjs'
import { inFolder } from '../core/shell.mjs'

const FVM_ACTIONS = ['use', 'install', 'global', 'remove']

// Versions and channels are typed into a shell command.
export const validSdkVersion = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._@/+-]{0,60}$/.test(v)

// `fvm api list` and `fvm api releases`
export function parseFvm(listOutput, releasesOutput) {
  const installed = (jsonFrom(listOutput).versions ?? []).map((v) => ({ name: String(v.name), flutter: v.flutterSdkVersion ?? null }))
  const releases = releasesOutput
    ? (jsonFrom(releasesOutput).versions ?? []).map((v) => ({ version: String(v.version), channel: String(v.channel) }))
    : []
  return { installed, releases: releases.filter((r) => validSdkVersion(r.version)) }
}

export function createFvm({ workspace, app }) {
  async function versions(withReleases) {
    const { dir } = await app.context()
    try {
      const list = await runIn(dir, 'fvm api list --compress --skip-size-calculation', { timeout: 90_000 })
      const releases = withReleases ? await runIn(dir, 'fvm api releases --limit 30 --compress', { timeout: 90_000 }) : null
      return { available: true, ...parseFvm(list.stdout, releases?.stdout) }
    } catch {
      return { available: false, installed: [], releases: [] }
    }
  }

  // Runs in a terminal: `fvm use` and `install` may ask questions.
  async function act(action, version) {
    if (!FVM_ACTIONS.includes(action)) throw new Error(`Unknown FVM action: ${action}`)
    if (!validSdkVersion(version)) throw new Error(`Invalid Flutter version: ${version}`)
    const { ws, below } = await app.context()
    const text = inFolder(below, `fvm ${action} ${version}`)
    await workspace.openTerminal(ws.id, `FVM: ${action} ${version}`, text)
    return text
  }

  return { versions, act }
}
