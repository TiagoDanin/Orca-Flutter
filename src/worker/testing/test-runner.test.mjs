import assert from 'node:assert/strict'
import { test } from 'node:test'
import { namePattern, parseLcov, testCommand, testReport, withFiles } from './test-runner.mjs'

test('the test tree nests groups, marks failures and names them for a rerun', () => {
  const report = testReport(process.cwd())
  const events = [
    { type: 'suite', suite: { id: 0, path: 'test/a_test.dart' } },
    { type: 'group', group: { id: 2, name: '' } },
    { type: 'group', group: { id: 3, suiteID: 0, name: 'math' } },
    { type: 'testStart', test: { id: 4, name: 'math adds (1+1)', suiteID: 0, groupIDs: [2, 3] } },
    { type: 'error', testID: 4, error: 'Expected: 3\n  Actual: 2' },
    { type: 'testDone', testID: 4, result: 'failure', hidden: false, skipped: false },
    { type: 'testStart', test: { id: 5, name: 'math ok', suiteID: 0, groupIDs: [2, 3] } },
    { type: 'testDone', testID: 5, result: 'success', hidden: false, skipped: false }
  ]
  for (const event of events) report.add(JSON.stringify(event))
  report.add('Building flutter tool...')
  const [file] = report.tree()
  assert.equal(file.icon, 'error')
  assert.deepEqual(file.children[0].children.map((t) => [t.label, t.icon]), [['adds (1+1)', 'error'], ['ok', 'check']])
  assert.deepEqual(report.summary(), { passed: 1, failed: 1, skipped: 0 })
  const command = testCommand('flutter', { targets: report.failed() })
  assert.match(command, /"test\/a_test\.dart" --name "/)
  assert.equal(testCommand('flutter', { targets: [report.target('f:test/a_test.dart')] }), 'flutter test --machine "test/a_test.dart"')
  assert.equal(testCommand('flutter', { targets: [report.target('t:4')] }).includes('--name'), true)
  const group = report.target('g:3')
  assert.deepEqual([group.name, group.group], ['math', true])
  const under = new RegExp(namePattern([group.name], { group: true }))
  assert.ok(under.test('math ok') && under.test('math') && !under.test('mathematics ok'))
  assert.deepEqual(withFiles(report.tree(), ['test/a_test.dart', 'test/b_test.dart']).map((n) => n.label), ['test/a_test.dart', 'test/b_test.dart'])
  const pattern = new RegExp(namePattern(['math adds (1+1)', 'say "hi" $x %y%']))
  assert.ok(pattern.test('math adds (1+1)') && pattern.test('say "hi" $x %y%') && !pattern.test('math adds (1+1) more'))
  assert.doesNotMatch(namePattern(['"$`%']), /["`%]/)
})

test('coverage is per file, least covered first', () => {
  const lcov = 'SF:lib\\a.dart\nDA:1,1\nDA:2,1\nend_of_record\nSF:lib/b.dart\nDA:1,0\nDA:2,4\nend_of_record\n'
  assert.deepEqual(parseLcov(lcov), { percent: 75, files: [{ file: 'lib/b.dart', percent: 50 }, { file: 'lib/a.dart', percent: 100 }] })
})
