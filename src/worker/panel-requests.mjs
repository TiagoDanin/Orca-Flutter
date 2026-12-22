// What the panel and the Dart IDE editor may ask the worker. Their input is untrusted: each module validates it.
import { analyze } from './project/analyze.mjs'

export function handlePanelRequests(orca, session, actions) {
  const { workspace, app, devices, configurations, platforms, devTools, deviceLog, tests, builds, dependencies, fvm, runningApp } = session

  // Requests that answer with data.
  const queries = {
    'flutter.devices': async () => ({ devices: await devices.list(), ...session.snapshot() }),
    'flutter.emulators': async () => ({ emulators: await devices.emulators() }),
    'flutter.logState': () => deviceLog.state(),
    'flutter.launchConfigurations': () => configurations.list(),
    'flutter.apps': () => app.list(),
    'flutter.project': ({ platformTypes } = {}) => platforms.info(platformTypes),
    'flutter.buildTargets': () => builds.targets(),
    'flutter.testState': () => tests.state(),
    'flutter.analyze': () => analyze(workspace),
    'flutter.dependencies': () => dependencies.list(),
    'flutter.fvm': ({ releases } = {}) => fvm.versions(releases === true),
    'flutter.widgets': () => runningApp.widgets(),
    ...session.editorHandlers
  }

  // Requests that do something and answer with the message the panel shows.
  const commands = {
    // Only ids from the table run, never an arbitrary string.
    'flutter.do': ({ id }) => {
      if (!Object.hasOwn(actions, id)) throw new Error(`Unknown Flutter command: ${id}`)
      return actions[id]()
    },
    'flutter.selectDevice': ({ id }) => devices.select(id),
    'flutter.launchEmulator': ({ id }) => devices.launchEmulator(id),
    'flutter.createEmulator': ({ name }) => devices.createEmulator(name),
    'flutter.startLog': ({ errors }) => deviceLog.start(errors === true),
    'flutter.stopLog': () => deviceLog.stop(),
    'flutter.selectConfiguration': ({ name }) => configurations.select(name),
    'flutter.saveConfiguration': ({ original, form }) => configurations.save(original, form),
    'flutter.selectApp': ({ app: folder }) => app.select(folder),
    'flutter.enablePlatform': ({ platform }) => platforms.enable(platform),
    'flutter.build': ({ target, mode }) => builds.run(target, mode),
    'flutter.runTests': (options) => tests.run(options),
    'flutter.cancelTests': () => tests.cancel(),
    'flutter.openTest': ({ key }) => tests.open(key),
    'flutter.upgradeDependency': ({ name, major }) => dependencies.upgrade(name, major === true),
    'flutter.removeDependency': ({ name }) => dependencies.remove(name),
    'flutter.fvmAction': ({ action, version }) => fvm.act(action, version),
    'flutter.openDevToolsPage': ({ page }) => devTools.openPage({ page }),
    'flutter.openWidget': ({ key }) => runningApp.openWidget(key),
    'flutter.openFile': ({ path }) => workspace.openFile(path)
  }

  for (const [name, query] of Object.entries(queries)) orca.panels.handle(name, query)
  for (const [name, command] of Object.entries(commands)) {
    orca.panels.handle(name, async (input) => ({ message: await command(input) }))
  }
}
