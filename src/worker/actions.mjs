// Every action is reachable from the command palette (`flutter.<id>`) and from the panel (`flutter.do`).
import { runInAllProjects } from './project/all-projects.mjs'
import { openInAndroidStudio, openInXcode } from './project/native-ides.mjs'

// Actions that open a new terminal with one SDK command. `tool` picks `flutter` or `dart` (both FVM-aware).
// `enter: false` types the command and leaves the rest (a name, a package) to the user.
const TERMINAL_COMMANDS = {
  createProject: { tool: 'flutter', title: 'Flutter: Create Project', args: 'create ', enter: false },
  doctor: { tool: 'flutter', title: 'Flutter: Doctor', args: 'doctor -v' },
  upgrade: { tool: 'flutter', title: 'Flutter: Upgrade', args: 'upgrade' },
  test: { tool: 'flutter', title: 'Flutter: Test', args: 'test' },
  testCoverage: { tool: 'flutter', title: 'Flutter: Test with Coverage', args: 'test --coverage' },
  pubGet: { tool: 'flutter', title: 'Flutter: Pub Get', args: 'pub get' },
  pubUpgrade: { tool: 'flutter', title: 'Flutter: Pub Upgrade', args: 'pub upgrade' },
  pubUpgradeMajor: { tool: 'flutter', title: 'Flutter: Pub Upgrade (major)', args: 'pub upgrade --major-versions' },
  pubOutdated: { tool: 'flutter', title: 'Flutter: Pub Outdated', args: 'pub outdated' },
  pubAdd: { tool: 'flutter', title: 'Flutter: Pub Add', args: 'pub add ', enter: false },
  pubAddDev: { tool: 'flutter', title: 'Flutter: Pub Add (dev)', args: 'pub add --dev ', enter: false },
  buildRunner: { tool: 'dart', title: 'Flutter: build_runner', args: 'run build_runner build --delete-conflicting-outputs' },
  genL10n: { tool: 'flutter', title: 'Flutter: Generate Localizations', args: 'gen-l10n' },
  clean: { tool: 'flutter', title: 'Flutter: Clean', args: 'clean' },
  analyze: { tool: 'dart', title: 'Dart: Analyze', args: 'analyze' },
  format: { tool: 'dart', title: 'Dart: Format', args: 'format .' },
  fixApply: { tool: 'dart', title: 'Dart: Fix', args: 'fix --apply' },
  dartdoc: { tool: 'dart', title: 'Dart: Generate Documentation', args: 'doc' }
}

// Single keys that `flutter run` understands (checked against flutter_tools resident_runner.dart, SDK 3.35).
const RUN_KEYS = {
  inspectWidget: 'i', // widget inspector on the device
  debugPaint: 'p',
  performanceOverlay: 'P',
  overridePlatform: 'o',
  toggleBrightness: 'b',
  screenshot: 's',
  openDevTools: 'v', // launches DevTools in the browser
  dumpWidgets: 'w',
  dumpRenderTree: 't'
}

// Debug toggles without a key, sent through the VM service.
const VM_ACTIONS = ['repaintRainbow', 'slowAnimations', 'debugBanner', 'paintBaselines', 'cancelInspectWidget']

export function createActions({ workspace, runs, devices, devTools, widgetPreview, runningApp }) {
  return {
    ...Object.fromEntries(Object.entries(TERMINAL_COMMANDS).map(([id, command]) => [id, () => workspace.runCommand(command)])),
    ...Object.fromEntries(Object.entries(RUN_KEYS).map(([id, key]) => [id, () => runs.sendKey(key)])),
    ...Object.fromEntries(VM_ACTIONS.map((id) => [id, () => runningApp.toggleExtension(id)])),
    run: () => runs.start('run'),
    runProfile: () => runs.start('runProfile'),
    runRelease: () => runs.start('runRelease'),
    attach: () => runs.start('attach'),
    rerun: () => runs.rerun(),
    stop: () => runs.sendKey('q'),
    hotReload: () => runs.sendKey('r', 'reloading'),
    hotRestart: () => runs.sendKey('R', 'restarting'),
    nextDevice: () => devices.next(),
    copyVmServiceUri: () => runningApp.copyVmServiceUri(),
    copyDtdUri: () => runningApp.copyDtdUri(),
    pubGetAll: () => runInAllProjects(workspace, 'pub get'),
    cleanAll: () => runInAllProjects(workspace, 'clean'),
    openInXcode: () => openInXcode(workspace),
    openInAndroidStudio: () => openInAndroidStudio(workspace),
    widgetPreview: () => widgetPreview.open(),
    openSidebar: () => devTools.openSidebar()
  }
}
