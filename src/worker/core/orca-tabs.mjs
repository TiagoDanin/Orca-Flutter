// Browser tabs inside Orca, opened through the `orca` CLI (plugins have no host call for them).
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

// Where the CLI lives depends on the install.
const ORCA_CLIS = [process.env.ORCA_CLI, '/Applications/Orca.app/Contents/Resources/bin/orca', 'orca'].filter(Boolean)

// Runs the orca CLI and returns its stdout.
async function orcaCli(args) {
  let last
  for (const cli of ORCA_CLIS) {
    try {
      return (await execFileAsync(cli, args, { timeout: 20_000, windowsHide: true })).stdout
    } catch (error) {
      last = error
    }
  }
  throw last ?? new Error('orca CLI not found')
}

// A browser tab shows the page title, and DevTools pages have none (the tab would show the url). Waits for the
// page to load, then sets the title and keeps it when the page tries to change it.
async function titleTab(pageId, worktree, title) {
  const where = worktree ? ['--worktree', `path:${worktree}`] : []
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 750))
    const tabs = JSON.parse(await orcaCli(['tab', 'list', ...where, '--json'])).result?.tabs ?? []
    const tab = tabs.find((t) => t.browserPageId === pageId)
    if (!tab) return // closed meanwhile
    if (!tab.loaded) continue
    if (!tab.active) await orcaCli(['tab', 'switch', '--page', pageId, ...where])
    const expression = `(() => { const t = ${JSON.stringify(title)}; const set = () => { if (document.title !== t) document.title = t }; set(); new MutationObserver(set).observe(document.head, { childList: true, subtree: true, characterData: true }) })()`
    await orcaCli(['eval', '--expression', expression, ...where])
    return
  }
}

// `worktree` is the workspace folder: without it Orca uses the worktree of the calling process, which is not ours.
// `title` names the tab; it is set after the page loads, without making the caller wait.
export async function openOrcaTab(url, { split, worktree, title } = {}) {
  const args = ['tab', 'create', '--url', url, '--json', ...(split ? ['--split', split] : []), ...(worktree ? ['--worktree', `path:${worktree}`] : [])]
  let out
  try {
    out = await orcaCli(args)
  } catch (error) {
    throw new Error(`Could not open a tab in Orca (${error?.message ?? 'orca CLI not found'}). Open ${url} in a browser.`)
  }
  const id = JSON.parse(out).result?.browserPageId
  if (title && id) void titleTab(id, worktree, title).catch(() => {})
}
