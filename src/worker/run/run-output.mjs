// Reads the terminal output of `flutter run`: its state, failures and service links. Pure, so it is unit tested.

// Newest matching line wins. A line that matches nothing keeps the previous state (returns null).
const RULES = [
  [/Application finished\.|Lost connection to device/, 'idle'],
  [/^\s*(?:Error: )?(?:Failed to build iOS app|Error launching application on |Gradle task \S+ failed with exit code |Failed to compile application\.|Build process failed)/, 'idle'],
  [/Performing hot reload/, 'reloading'],
  [/Performing hot restart/, 'restarting'],
  // "Try again" ends a reload or restart that failed: the app keeps running.
  [/Reloaded \d+ of \d+ libraries|Restarted application in|Flutter run key commands|Try again after fixing the above error/, 'running'],
  [/Launching |Running Gradle task|Running Xcode build|Building /, 'starting']
]

export function detectState(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    for (const [pattern, state] of RULES) if (pattern.test(lines[i])) return state
  }
  return null
}

// The newest line of `flutter run` output that reports a failed build, reload or restart, or null.
const FAILURES = /Hot (reload|restart) was rejected|Compilation failed|Failed to build|Gradle task .* failed|Build failed|\.dart:\d+:\d+: Error:/

export function detectFailure(lines) {
  for (let i = lines.length - 1; i >= 0; i--) if (FAILURES.test(lines[i])) return lines[i].trim()
  return null
}

// `flutter run` prints "The Flutter DevTools debugger and profiler on <device> is available at: <url>" and
// "A Dart VM Service on <device> is available at: <url>".
export function extractLinks(lines) {
  const links = {}
  for (const line of lines) {
    const devTools = /Flutter DevTools debugger and profiler on .* is available at: (https?:\/\/\S+)/.exec(line)
    if (devTools) links.devTools = devTools[1]
    const vmService = /A Dart VM Service on .* is available at: (https?:\/\/\S+)/.exec(line)
    if (vmService) links.vmService = vmService[1]
  }
  return links
}
