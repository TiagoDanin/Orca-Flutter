// `dart analyze` as a list of problems for the panel.
import { relativePath } from '../core/paths.mjs'
import { runIn } from '../core/processes.mjs'

// `dart analyze --format=machine`: SEVERITY|TYPE|CODE|FILE|LINE|COL|LENGTH|MESSAGE, with \\ and \| escaped.
function splitMachineLine(line) {
  const cells = ['']
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && i + 1 < line.length) cells[cells.length - 1] += line[++i]
    else if (line[i] === '|') cells.push('')
    else cells[cells.length - 1] += line[i]
  }
  return cells
}

export function parseAnalyze(stdout, limit = 200) {
  const problems = []
  for (const line of stdout.split(/\r?\n/)) {
    const c = splitMachineLine(line)
    if (c.length < 8 || !/^(ERROR|WARNING|INFO)$/.test(c[0])) continue
    problems.push({
      severity: c[0].toLowerCase(),
      code: c[2],
      file: c[3],
      line: Number(c[4]),
      column: Number(c[5]),
      message: c.slice(7).join('|')
    })
    if (problems.length >= limit) break
  }
  return problems
}

// `dart analyze` exits non-zero when it finds problems, but the report is still on stdout.
export async function analyze(workspace) {
  const ws = await workspace.focused()
  let stdout
  try {
    ;({ stdout } = await runIn(ws.path, `${ws.dart} analyze --format=machine`, { timeout: 120_000 }))
  } catch (error) {
    if (typeof error.stdout !== 'string' || error.stdout === '') throw error
    stdout = error.stdout
  }
  return { problems: parseAnalyze(stdout).map((p) => ({ ...p, display: relativePath(ws.path, p.file) })) }
}
