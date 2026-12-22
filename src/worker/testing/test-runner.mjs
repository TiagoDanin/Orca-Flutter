// `flutter test --machine` for the panel's Tests tab: the tree of files, groups and tests, rerunning the
// failed ones, and line coverage from the LCOV report.
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { killTree } from '../core/processes.mjs'

const MAX_ITEMS = 1500 // a Tree takes 2000
const MAX_COMMAND = 7000 // cmd.exe stops at 8191

// Collects the events of one run. `add` takes a line of output; anything that is not an event is ignored.
export function testReport(root) {
  const suites = new Map()
  const groups = new Map()
  const tests = new Map()
  const path = (suiteId) => {
    const found = suites.get(suiteId) ?? ''
    return relative(root, resolve(root, found)).replaceAll('\\', '/')
  }

  function add(line) {
    let e
    try {
      e = JSON.parse(line)
    } catch {
      return false
    }
    if (e?.type === 'suite') suites.set(e.suite.id, e.suite.path)
    else if (e?.type === 'group') groups.set(e.group.id, e.group)
    else if (e?.type === 'testStart') {
      const { id, name, suiteID, groupIDs, url } = e.test
      tests.set(id, { name, suite: suiteID, groups: groupIDs, url: e.test.root_url ?? url, result: null, error: null })
    } else if (e?.type === 'error') {
      const test = tests.get(e.testID)
      if (test) test.error ??= String(e.error)
    } else if (e?.type === 'testDone') {
      const test = tests.get(e.testID)
      if (!test) return false
      // Hidden entries are the runner's own "loading x.dart" steps, shown only when they fail.
      if (e.hidden && e.result === 'success') tests.delete(e.testID)
      else {
        test.result = e.skipped ? 'skipped' : e.result === 'success' ? 'passed' : 'failed'
        test.load = e.hidden === true || test.groups.length === 0
      }
    } else return false
    return true
  }

  const all = () => [...tests.values()]
  const failed = () => all().filter((t) => t.result === 'failed').map((t) => ({ file: path(t.suite), name: t.load ? null : t.name }))

  function summary() {
    const count = (result) => all().filter((t) => t.result === result).length
    return { passed: count('passed'), failed: count('failed'), skipped: count('skipped') }
  }

  // What running a tree key means: a file, everything under a group, or one test.
  function target(key) {
    const id = Number(key.slice(2))
    if (key.startsWith('f:')) return { file: key.slice(2) }
    if (key.startsWith('g:')) {
      const group = groups.get(id)
      return group ? { file: path(group.suiteID), name: group.name, group: true } : null
    }
    const test = tests.get(id)
    return test ? { file: path(test.suite), name: test.load ? null : test.name } : null
  }

  // file > group > test. A group or test name starts with its parent's, which the label leaves out.
  function tree() {
    const roots = new Map()
    const nodes = new Map()
    let items = 0
    const icon = (result) => ({ passed: 'check', failed: 'error', skipped: 'warning' })[result] ?? 'circle'
    // Failures first, so the limit never hides one.
    const ordered = [...tests.entries()].sort(([, a], [, b]) => (b.result === 'failed') - (a.result === 'failed'))
    for (const [id, test] of ordered) {
      if (items >= MAX_ITEMS) break
      const file = path(test.suite)
      let parent = roots.get(file)
      if (!parent) {
        parent = { key: `f:${file}`, label: file, icon: 'check', children: [] }
        roots.set(file, parent)
        items++
      }
      const chain = [parent]
      let prefix = ''
      for (const groupId of test.groups) {
        const name = groups.get(groupId)?.name
        if (!name) continue
        let node = nodes.get(groupId)
        if (!node) {
          node = { key: `g:${groupId}`, label: name.slice(prefix.length).trim().slice(0, 200), icon: 'check', children: [] }
          nodes.set(groupId, node)
          parent.children.push(node)
          items++
        }
        parent = node
        prefix = name
        chain.push(node)
      }
      parent.children.push({
        key: `t:${id}`,
        label: (test.load ? 'Could not load' : test.name.slice(prefix.length).trim()).slice(0, 200),
        ...(test.error ? { description: test.error.split('\n').find((l) => l.trim())?.trim().slice(0, 200) } : {}),
        icon: icon(test.result)
      })
      items++
      if (test.result === 'failed') for (const node of chain) node.icon = 'error'
    }
    return [...roots.values()]
  }

  // The file a tree key belongs to, to open it.
  function fileOf(key) {
    if (key.startsWith('f:')) return resolve(root, key.slice(2))
    const test = tests.get(Number(key.slice(2)))
    if (!test) return null
    return test.url?.startsWith('file:') ? fileURLToPath(test.url) : resolve(root, path(test.suite))
  }

  return { add, tree, summary, failed, fileOf, target }
}

// Every *_test.dart under test/, to pick one before anything ran.
export function testFiles(dir) {
  try {
    return readdirSync(join(dir, 'test'), { recursive: true })
      .map((file) => `test/${String(file).replaceAll('\\', '/')}`)
      .filter((file) => file.endsWith('_test.dart'))
      .sort()
      .slice(0, 400)
  } catch {
    return []
  }
}

// The tree of a run plus the test files it did not include.
export function withFiles(tree, files) {
  const listed = new Set(tree.map((node) => node.label))
  return [...tree, ...files.filter((f) => !listed.has(f)).map((f) => ({ key: `f:${f}`, label: f, icon: 'circle' }))]
}

const escaped = (name) => name.replace(/[^A-Za-z0-9 _-]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

// A RegExp for exactly these names, or for everything under a group, spelled with characters no shell touches inside "...".
export const namePattern = (names, { group = false } = {}) => `^(?:${names.map(escaped).join('|')})${group ? '(?: .*)?' : ''}$`

export function testCommand(flutter, { coverage = false, targets = [] } = {}) {
  const base = `${flutter} test --machine${coverage ? ' --coverage' : ''}`
  if (targets.length === 0) return base
  const files = [...new Set(targets.map((t) => t.file))]
  if (files.some((f) => /["$`%]/.test(f))) throw new Error('A test file name has characters the shell would expand')
  const command = `${base} ${files.map((f) => `"${f}"`).join(' ')}`
  // A whole file, or one that did not load, has no names, and a filter would skip all of its tests.
  if (targets.some((t) => !t.name)) return command
  const filtered = `${command} --name "${namePattern(targets.map((t) => t.name), { group: targets[0].group })}"`
  // Too many to name: run the whole files instead.
  return filtered.length <= MAX_COMMAND ? filtered : command
}

// Line coverage per file of an LCOV report, least covered first.
export function parseLcov(text) {
  const files = []
  let file = null
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('SF:')) file = { file: line.slice(3).replaceAll('\\', '/'), found: 0, hit: 0 }
    else if (file && line.startsWith('DA:')) {
      file.found++
      if (Number(line.split(',')[1]) > 0) file.hit++
    } else if (file && line === 'end_of_record') {
      files.push(file)
      file = null
    }
  }
  const percent = (hit, found) => (found ? Math.round((hit / found) * 1000) / 10 : 0)
  const total = files.reduce((t, f) => ({ found: t.found + f.found, hit: t.hit + f.hit }), { found: 0, hit: 0 })
  return {
    percent: percent(total.hit, total.found),
    files: files.map((f) => ({ file: f.file, percent: percent(f.hit, f.found) })).sort((a, b) => a.percent - b.percent).slice(0, 200)
  }
}

const idle = { running: false, tree: [], summary: { passed: 0, failed: 0, skipped: 0 }, coverage: null, error: null }

export function createTestRunner({ onUpdate, start = spawn }) {
  const runs = new Map() // workspaceId -> { report, child, state, dir }
  // `dir` is the app the panel is on: its test files are listed even before they run.
  const state = (workspaceId, dir) => {
    const current = runs.get(workspaceId)
    const shown = current && (!dir || current.dir === dir) ? current.state : idle
    return { ...shown, tree: withFiles(shown.tree, dir ? testFiles(dir) : []) }
  }

  function run(workspaceId, { flutter, dir, onlyFailed, coverage, key = null }) {
    const previous = runs.get(workspaceId)
    if (previous?.state.running) throw new Error('Tests are already running')
    let targets = []
    if (onlyFailed) {
      targets = previous?.dir === dir ? previous.report.failed() : []
      if (targets.length === 0) throw new Error('No failed tests to run again')
    } else if (key !== null) {
      // A file that has not run is only in the list of test files.
      const found = key.startsWith('f:')
        ? testFiles(dir).includes(key.slice(2)) && { file: key.slice(2) }
        : previous?.dir === dir && previous.report.target(key)
      if (!found) throw new Error('That test is no longer listed')
      targets = [found]
    }
    const command = testCommand(flutter, { coverage, targets })
    const lcov = join(dir, 'coverage', 'lcov.info')
    // A stale report would pass for this run's.
    if (coverage) rmSync(lcov, { force: true })
    const report = testReport(dir)
    const child = start(command, { cwd: dir, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const current = { report, child, dir, state: { ...idle, running: true } }
    runs.set(workspaceId, current)

    let timer = null
    const publish = (changes = {}) => {
      clearTimeout(timer)
      timer = null
      current.state = { ...current.state, ...changes, tree: report.tree(), summary: report.summary() }
      if (runs.get(workspaceId) === current) onUpdate(workspaceId, state(workspaceId, dir))
    }
    let buffer = ''
    let errors = ''
    let events = 0
    const read = (line) => {
      if (report.add(line)) {
        events++
        timer ??= setTimeout(publish, 500)
      }
    }
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const parts = buffer.split('\n')
      buffer = parts.pop()
      parts.forEach(read)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => (errors = (errors + chunk).slice(-2000)))
    child.on('error', (error) => publish({ running: false, error: error.message }))
    child.on('close', (code) => {
      if (buffer) read(buffer)
      if (!current.state.running) return
      let result = null
      if (coverage) {
        try {
          result = parseLcov(readFileSync(lcov, 'utf8'))
          result.files = result.files.map((f) => ({ ...f, path: resolve(dir, f.file) }))
        } catch {
          // no report: the tests did not get that far
        }
      }
      const error = code !== 0 && (events === 0 || report.summary().failed === 0) ? errors.trim() || `flutter test exited with code ${code}` : null
      publish({ running: false, coverage: result, error })
    })
    publish()
    return 'Running tests'
  }

  function cancel(workspaceId) {
    const current = runs.get(workspaceId)
    if (!current?.state.running) return
    current.state = { ...current.state, running: false, error: 'Cancelled' }
    killTree(current.child.pid)
    onUpdate(workspaceId, state(workspaceId, current.dir))
  }

  function dispose() {
    for (const { child, state: s } of runs.values()) if (s.running) killTree(child.pid)
  }

  const fileOf = (workspaceId, key, dir) =>
    key.startsWith('f:') && testFiles(dir).includes(key.slice(2)) ? resolve(dir, key.slice(2)) : (runs.get(workspaceId)?.report.fileOf(key) ?? null)

  return { run, cancel, dispose, state, fileOf }
}
