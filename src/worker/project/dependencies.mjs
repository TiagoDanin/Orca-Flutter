// The packages of the selected app: what is outdated, and upgrading or removing one.
import { jsonFrom, runIn } from '../core/processes.mjs'
import { inFolder } from '../core/shell.mjs'

// `pub outdated --json --show-all`
export function parseOutdated(stdout) {
  const version = (v) => (typeof v?.version === 'string' ? v.version : null)
  return (jsonFrom(stdout).packages ?? [])
    .filter((p) => p.kind === 'direct' || p.kind === 'dev')
    .map((p) => ({
      name: String(p.package),
      kind: p.kind,
      current: version(p.current),
      upgradable: version(p.upgradable),
      latest: version(p.latest),
      discontinued: p.isDiscontinued === true
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
}

export function createDependencies({ workspace, app }) {
  async function list() {
    const { dir, flutter } = await app.context()
    // `flutter pub outdated` covers FVM and the SDK path through `flutter`.
    const { stdout } = await runIn(dir, `${flutter} pub outdated --json --show-all`, { timeout: 90_000 })
    return { packages: parseOutdated(stdout) }
  }

  // `verb` is one of ours; the name goes into the command line.
  async function pubInTerminal(verb, name, title) {
    if (typeof name !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Invalid package name: ${name}`)
    const { ws, flutter, below } = await app.context()
    const text = inFolder(below, `${flutter} pub ${verb} ${name}`)
    await workspace.openTerminal(ws.id, title, text)
    return text
  }

  return {
    list,
    upgrade: (name, major) => pubInTerminal(major ? 'upgrade --major-versions' : 'upgrade', name, `Flutter: Upgrade ${name}`),
    remove: (name) => pubInTerminal('remove', name, `Flutter: Remove ${name}`)
  }
}
