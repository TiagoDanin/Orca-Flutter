// Command lines typed into a terminal: flags, quoting and folders. Pure, so it is unit tested.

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
function cdText(dir) {
  if (/["$`%\r\n]/.test(dir)) throw new Error(`Unsupported characters in folder: ${dir}`)
  return `cd "${dir}"`
}

// `command` run in `dir`, or as it is when `dir` is empty (the terminal's own folder).
export const inFolder = (dir, command) => (dir ? `${cdText(dir)} && ${command}` : command)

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
  const command = [preCommand, inFolder(dir, parts.join(' '))].filter(Boolean).join(' && ')
  // PowerShell has no per-command prefix, so the variables are set first, for this terminal only.
  if (platform !== 'win32') return command
  return vars.map(([name, value]) => `$env:${name}='${value.replace(/['\u2018-\u201B]/g, '$&$&')}'; `).join('') + command
}
