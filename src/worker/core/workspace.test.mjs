import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { isInside } from './paths.mjs'
import { workspaceIdOf } from './workspace.mjs'

test('isInside accepts files under the root and refuses everything else', () => {
  const root = join('/', 'work', 'app')
  assert.ok(isInside(root, join(root, 'lib', 'main.dart')))
  assert.ok(!isInside(root, root))
  assert.ok(!isInside(root, join(root, '..', 'secret.txt')))
  assert.ok(!isInside(root, join('/', 'work', 'app2', 'x.dart')))
})

test('workspaceIdOf refuses a null context (no workspace focused)', () => {
  assert.throws(() => workspaceIdOf(null), /Focus a workspace first/)
  assert.throws(() => workspaceIdOf({}), /Focus a workspace first/)
  assert.equal(workspaceIdOf({ workspaceId: 'w1' }), 'w1')
})
