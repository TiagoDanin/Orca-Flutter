// Child processes: run a command and read it, and stop what we started, even after the worker was killed.
import { exec, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)

// Commands are built only from constants (`flutter`, `fvm flutter`, `dart`...) and validated values,
// so running them through the shell is safe. Used for commands whose output the worker reads.
export function runIn(dir, command, { timeout = 60_000 } = {}) {
  if (!dir) throw new Error('This needs a local workspace')
  return execAsync(command, { cwd: dir, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
}

// Flutter, FVM and pub may print warnings around the JSON.
export function jsonFrom(stdout) {
  const start = stdout.indexOf('{')
  if (start < 0) throw new Error('No JSON in the command output')
  return JSON.parse(stdout.slice(start, stdout.lastIndexOf('}') + 1))
}

// Kills a process and everything it started. Orca can stop the worker without running exit handlers, so callers
// also record pids (createPidStore), which are killed on the next start.
export function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    else process.kill(-pid, 'SIGTERM')
  } catch {
    // already gone
  }
}

// Image name of a Windows pid ("cmd.exe"), or '' when no such process runs.
function windowsImageName(pid) {
  const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return /^"([^"]+)"/.exec(out.trim())?.[1] ?? ''
}

// Only kills a recorded pid that still runs one of our tools (the pid may have been reused since).
// shortcut: on Windows the recorded pid is the shell (cmd.exe), so a reused pid that is another cmd.exe would still
// match; Windows has no cheap command-line check, revisit if it ever bites.
function killStale(pids) {
  for (const pid of pids ?? []) {
    if (!Number.isInteger(pid) || pid <= 1) continue
    try {
      const ours =
        process.platform === 'win32'
          ? /^(cmd|dart|dartvm|dartaotruntime|fvm|flutter)\.(exe|bat)$/i.test(windowsImageName(pid))
          : /tooling-daemon|devtools|widget-preview/.test(execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }))
      if (ours) killTree(pid)
    } catch {
      // not running
    }
  }
}

// The pids of long-running tools, kept in plugin storage.
export function createPidStore(orca) {
  const set = (pids) => orca.storage.set('pids', pids.filter(Boolean))
  return {
    set,
    add: async (pid) => set([...((await orca.storage.get('pids')) ?? []), pid]),
    async killLeftovers() {
      killStale(await orca.storage.get('pids'))
      await set([])
    }
  }
}
