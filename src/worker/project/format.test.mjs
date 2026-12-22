import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { formatDart } from './format.mjs'

const hasDart = spawnSync('dart --version', { shell: true }).status === 0

test('formatDart formats through the real dart and leaves broken code alone', { skip: !hasDart }, async () => {
  // A long limit: this checks the output, not the speed (a cold `dart` start can take over the 1.5 s the save hook allows).
  assert.equal(await formatDart('dart', 'void main(){print( 1+2 );}\n', process.cwd(), 20_000), 'void main() {\n  print(1 + 2);\n}\n')
  assert.equal(await formatDart('dart', 'void main( {', process.cwd(), 20_000), null)
  assert.equal(await formatDart('definitely-not-a-command', 'x', process.cwd()), null)
})
