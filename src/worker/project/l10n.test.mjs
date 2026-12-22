import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { localizationProject } from './l10n.mjs'

test('only an arb file inside a Flutter project generates localizations', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'l10n-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'lib', 'l10n'), { recursive: true })
  mkdirSync(join(root, 'tool'))
  writeFileSync(join(root, 'pubspec.yaml'), 'dependencies:\n  flutter:\n    sdk: flutter\n')
  writeFileSync(join(root, 'tool', 'pubspec.yaml'), 'name: tool\n')
  assert.equal(localizationProject(join(root, 'lib', 'l10n', 'app_en.arb')), root)
  assert.equal(localizationProject(join(root, 'lib', 'l10n', 'app_en.json')), null)
  assert.equal(localizationProject(join(root, '.dart_tool', 'app_en.arb')), null)
  assert.equal(localizationProject(join(root, 'tool', 'app_en.arb')), null)
})