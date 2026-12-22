import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectFailure, detectState, extractLinks } from './run-output.mjs'

test('detectState follows the newest meaningful line', () => {
  assert.equal(detectState(['Launching lib/main.dart on Pixel in debug mode...']), 'starting')
  assert.equal(detectState(['Launching lib/main.dart', 'Flutter run key commands.']), 'running')
  assert.equal(detectState(['Flutter run key commands.', 'Performing hot reload...']), 'reloading')
  assert.equal(detectState(['Performing hot reload...', 'Reloaded 1 of 500 libraries in 300ms.']), 'running')
  assert.equal(detectState(['Performing hot restart...']), 'restarting')
  assert.equal(detectState(['Flutter run key commands.', 'Application finished.']), 'idle')
  assert.equal(detectState(['some app log', 'another log']), null)
  assert.equal(detectState([]), null)
})

test('detectFailure returns the newest failure line, or null', () => {
  assert.equal(detectFailure(['Reloaded 1 of 10 libraries']), null)
  assert.equal(detectFailure(['Hot reload was rejected: x', 'lib/a.dart:3:1: Error: bad']), 'lib/a.dart:3:1: Error: bad')
  assert.equal(detectFailure(['Running Gradle task assembleDebug...', 'Gradle task assembleDebug failed with exit code 1']), 'Gradle task assembleDebug failed with exit code 1')
})

test('extractLinks finds the DevTools and VM Service URLs', () => {
  const lines = [
    'A Dart VM Service on Windows is available at: http://127.0.0.1:5000/abc=/',
    'The Flutter DevTools debugger and profiler on Windows is available at: http://127.0.0.1:5001?uri=http://127.0.0.1:5000/abc=/',
    'unrelated'
  ]
  assert.deepEqual(extractLinks(lines), {
    vmService: 'http://127.0.0.1:5000/abc=/',
    devTools: 'http://127.0.0.1:5001?uri=http://127.0.0.1:5000/abc=/'
  })
  assert.deepEqual(extractLinks(['nothing']), {})
})
