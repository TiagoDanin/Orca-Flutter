// `.vscode/launch.json` and `.vscode/tasks.json`: the per-environment run setup Dart-Code uses.
// Orca has no launch contribution point, so the plugin reads the same files and appends the chosen
// configuration's `args` to `flutter run`, running its `preLaunchTask` first. Pure, so it is unit tested.

// VS Code reads these files as JSONC: line and block comments, and trailing commas.
export function stripJsonc(text) {
  const out = []
  let inString = false
  let inLine = false
  let inBlock = false
  let commaAt = -1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const next = text[i + 1]
    if (inLine) {
      if (c === '\n') {
        inLine = false
        out.push(c)
      }
      continue
    }
    if (inBlock) {
      if (c === '*' && next === '/') {
        inBlock = false
        i++
      }
      continue
    }
    if (inString) {
      out.push(c)
      if (c === '\\') {
        out.push(next)
        i++
      } else if (c === '"') inString = false
      continue
    }
    if (c === '"') {
      if (commaAt >= 0) out.splice(commaAt, 0, ',')
      commaAt = -1
      inString = true
      out.push(c)
    } else if (c === '/' && next === '/') {
      inLine = true
      i++
    } else if (c === '/' && next === '*') {
      inBlock = true
      i++
    } else if (c === ',') {
      let at = out.length
      while (at > 0 && (out[at - 1] === ' ' || out[at - 1] === '\t' || out[at - 1] === '\n' || out[at - 1] === '\r')) at--
      commaAt = at
    } else if (c === '}' || c === ']') {
      commaAt = -1
      out.push(c)
    } else if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      out.push(c)
    } else {
      if (commaAt >= 0) out.splice(commaAt, 0, ',')
      commaAt = -1
      out.push(c)
    }
  }
  return out.join('')
}

export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text))
}

// The Dart and Flutter entries of launch.json, with the shell command of their preLaunchTask (a label in tasks.json).
export function launchConfigurations(launchText, tasksText) {
  const launch = launchText ? parseJsonc(launchText) : {}
  const tasks = tasksText ? parseJsonc(tasksText) : {}
  const commands = new Map()
  for (const task of Array.isArray(tasks.tasks) ? tasks.tasks : []) {
    if (typeof task?.label === 'string' && typeof task?.command === 'string') commands.set(task.label, task.command)
  }
  const list = []
  for (const entry of Array.isArray(launch.configurations) ? launch.configurations : []) {
    const name = entry?.name
    const type = entry?.type
    if (typeof name !== 'string' || typeof type !== 'string' || !/^(dart|flutter)$/i.test(type)) continue
    // Both end up on the `flutter run` line, `toolArgs` first, as in Dart-Code.
    const args = [entry.toolArgs, entry.args].flatMap((list) => (Array.isArray(list) ? list.filter((a) => typeof a === 'string') : []))
    const preLaunchTask = typeof entry.preLaunchTask === 'string' ? entry.preLaunchTask : null
    const extra = {}
    for (const key of ['program', 'cwd', 'deviceId']) if (typeof entry[key] === 'string' && entry[key]) extra[key] = entry[key]
    const env = Object.entries(entry.env ?? {}).filter(([, value]) => typeof value === 'string')
    if (env.length) extra.env = Object.fromEntries(env)
    list.push({ name, args, preLaunchTask, preCommand: preLaunchTask ? (commands.get(preLaunchTask) ?? null) : null, ...extra })
  }
  return list
}

// `${workspaceFolder}` and `${workspaceRoot}`, the variables launch.json paths usually use.
export const expandVariables = (value, root) => value.replace(/\$\{workspace(Folder|Root)\}/g, () => root)

export const hasFlag = (args, ...names) => args.some((a) => names.includes(a.split('=')[0]))

// Keeps (or with `drop`, removes) the named flags and their values, in both `--x=v` and `--x v` forms.
export function pickFlags(args, names, { drop = false } = {}) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    const named = names.includes(args[i].split('=')[0])
    const take = named && !args[i].includes('=') && i + 1 < args.length ? 2 : 1
    if (named !== drop) out.push(...args.slice(i, i + take))
    i += take - 1
  }
  return out
}

const plain = /^[A-Za-z0-9_@%+=:,./-]+$/
// PowerShell (Windows) doubles a quote inside '...' and also treats curly quotes as one; POSIX shells close and reopen.
const shellQuote = (value, platform) => {
  if (plain.test(value)) return value
  return platform === 'win32' ? `'${value.replace(/['\u2018-\u201B]/g, '$&$&')}'` : `'${value.replaceAll("'", `'\\''`)}'`
}

// `cd "dir"` is the one form cmd, PowerShell and POSIX shells all read, so the path cannot hold what they expand.
export function cdText(dir) {
  if (/["$`%\r\n]/.test(dir)) throw new Error(`Unsupported characters in folder: ${dir}`)
  return `cd "${dir}"`
}

// `[preLaunchTask &&] [cd dir &&] flutter run <args> -d <device>`, with `env` set for the command.
// Values come from the repository's own launch.json or from the panel.
// shortcut: `&&` and `$env:` assume PowerShell 7+ on Windows (not 5.1 or cmd), revisit if Orca exposes the terminal shell.
export function runCommandText(base, args = [], preCommand = null, deviceId = null, { env = {}, dir = '', platform = process.platform } = {}) {
  const parts = [base, ...args.map((a) => shellQuote(a, platform))]
  // A device named in launch.json wins over the selected one.
  if (deviceId && !hasFlag(args, '-d', '--device-id')) parts.push('-d', shellQuote(deviceId, platform))
  const vars = Object.entries(env)
  for (const [name] of vars) if (!/^[A-Za-z_]\w*$/.test(name)) throw new Error(`Invalid environment variable name: ${name}`)
  if (vars.length && platform !== 'win32') parts.unshift('env', ...vars.map(([name, value]) => `${name}=${shellQuote(value, platform)}`))
  const command = [preCommand, dir ? cdText(dir) : null, parts.join(' ')].filter(Boolean).join(' && ')
  // PowerShell has no per-command prefix, so the variables are set first, for this terminal only.
  if (platform !== 'win32') return command
  return vars.map(([name, value]) => `$env:${name}='${value.replace(/['\u2018-\u201B]/g, '$&$&')}'; `).join('') + command
}
