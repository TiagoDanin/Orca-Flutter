// The Flutter Sidebar of the Dart-Code extension, drawn with Orca components: Debug Sessions, Devices,
// DevTools and DevTools Extensions, in that order, then Flutter Tools. Orca panels have no header actions, so the
// three buttons of the original header (new project, DevTools, doctor) live in the sections instead.
import {
  atom,
  Button,
  Collapsible,
  Grid,
  Heading,
  IconButton,
  List,
  ListItem,
  Row,
  Stack,
  Text,
  plugin,
  read,
  set
} from 'orca'
import { fail, guarded, result } from './panel-common'
import { Configurations, configuration, refreshConfigurations } from './panel-configuration'
import { Build, refreshBuildTargets } from './panel-build'
import { Tests, applyTests, refreshTests } from './panel-tests'
import { Dependencies, DeviceLog, Emulators, FlutterVersions, Widgets, applyLog } from './panel-tools'

type Device = { id: string; name: string; platform: string; platformType?: string | null; emulatorId?: string | null }
type Emulator = { id: string; name: string; platform: string; platformType?: string | null }
type Snapshot = {
  device: { id: string; name: string } | null
  configuration: string | null
  state: string
  session: { title: string; device: string | null } | null
}
type Project = { platforms: string[]; extensions: string[] }
type Problem = { severity: string; file: string; line: number; message: string; display: string }

// DevTools routes in the order of the Dart-Code sidebar (mirrored in run.mjs DEVTOOLS_PAGES).
// `needsSession`: greyed while nothing runs, as in the original.
const DEVTOOLS_PAGES: { id: string; title: string; icon: string; needsSession?: boolean }[] = [
  { id: 'inspector', title: 'Flutter Inspector', icon: 'search', needsSession: true },
  { id: 'performance', title: 'Performance', icon: 'activity' },
  { id: 'cpu-profiler', title: 'CPU Profiler', icon: 'gauge' },
  { id: 'memory', title: 'Memory', icon: 'database' },
  { id: 'network', title: 'Network', icon: 'globe' },
  { id: 'logging', title: 'Logging', icon: 'file-text', needsSession: true },
  { id: 'app-size', title: 'App Size', icon: 'package' },
  { id: 'deep-links', title: 'Deep Links', icon: 'link' },
  { id: 'dtd', title: 'DTD Tools', icon: 'settings' }
]

const DEVICE_ICONS: Record<string, string> = { android: 'rocket', ios: 'rocket', web: 'globe' }

// Everyone with commits in the repository; src/manifest.test.mjs keeps it in step with git.
const CONTRIBUTORS = ['Tiago Danin', 'Sergio Malkin', 'Josue Erazo']
const devices = atom<Device[]>([])
const emulators = atom<Emulator[]>([])
const selected = atom<string | null>(null)
const session = atom<Snapshot['session']>(null)
const project = atom<Project>({ platforms: [], extensions: [] })
const problems = atom<Problem[] | null>(null)

function apply(snapshot: Snapshot): void {
  set(selected, snapshot.device?.id ?? null)
  set(configuration, snapshot.configuration ?? null)
  set(session, snapshot.session ?? null)
}

// 120 s is the longest a request may wait: Pub Get for All Projects and starting DevTools take longer than the 30 s default.
const act = (id: string) => guarded(async () => (await plugin.request('flutter.do', { id }, { timeoutMs: 120000 })).message)

// Platform types of the devices and emulators decide which "Enable <platform>" rows show (Dart-Code device_manager.ts).
async function refreshProject(): Promise<void> {
  try {
    const types = [...read(devices).map((d) => d.platformType), ...read(emulators).map((e) => e.platformType)].filter(Boolean)
    set(project, await plugin.request('flutter.project', { platformTypes: types }, { timeoutMs: 30000 }))
  } catch (error) {
    fail(error)
  }
}

async function refreshDevices(): Promise<void> {
  try {
    const { devices: list, ...snapshot } = await plugin.request('flutter.devices', {}, { timeoutMs: 60000 })
    set(devices, list)
    apply(snapshot)
    void refreshProject()
  } catch (error) {
    fail(error)
  }
}

async function refreshEmulators(): Promise<void> {
  try {
    const { emulators: list } = await plugin.request('flutter.emulators', {}, { timeoutMs: 60000 })
    set(emulators, list as Emulator[])
    void refreshProject()
  } catch (error) {
    fail(error)
  }
}

const pick = (id: string) =>
  guarded(async () => (await plugin.request('flutter.selectDevice', { id }, { timeoutMs: 60000 })).message)

// Starts the emulator or simulator, then looks for the new device while it boots.
const launchEmulator = (id: string) =>
  guarded(async () => {
    const message = (await plugin.request('flutter.launchEmulator', { id })).message
    if (typeof setTimeout === 'function') for (const seconds of [15, 30, 60]) setTimeout(() => void refreshDevices(), seconds * 1000)
    return message
  })

const enablePlatform = (platform: string) =>
  guarded(async () => (await plugin.request('flutter.enablePlatform', { platform })).message)

// A DevTools page opens in a browser tab inside Orca, connected to the running app.
const openDevTools = (page: string) =>
  guarded(async () => (await plugin.request('flutter.openDevToolsPage', { page }, { timeoutMs: 60000 })).message)

const analyze = () =>
  guarded(async () => {
    set(problems, null)
    const found = await plugin.request('flutter.analyze', {}, { timeoutMs: 120000 })
    set(problems, found.problems)
    return found.problems.length === 0 ? 'No problems found.' : `${found.problems.length} problems.`
  })

const openProblem = (file: string) =>
  guarded(async () => (await plugin.request('flutter.openFile', { path: file })).message)


/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: { subscriptions: unknown[] }): void {
  ctx.subscriptions.push(plugin.on('flutter.state', apply))
  ctx.subscriptions.push(plugin.on('flutter.workspace', refreshAll))
  ctx.subscriptions.push(plugin.on('flutter.tests', applyTests))
  ctx.subscriptions.push(plugin.on('flutter.log', applyLog))
  refreshAll()
}

function refreshAll(): void {
  void refreshConfigurations()
  void refreshDevices()
  void refreshEmulators()
  void refreshBuildTargets()
  void refreshTests()
}

// Another app of the monorepo has other platforms.
function appChanged(): void {
  void refreshProject()
  void refreshBuildTargets()
}

// The main action of the page: start a run, or control the one in progress.
function RunControls() {
  const current = read(session)
  if (current) {
    return (
      <Stack gap="xs">
        <List label="Debug sessions">
          <ListItem icon="bug" title={current.title} description={current.device ?? undefined} current />
        </List>
        <Row gap="xs" wrap>
          <Button icon="zap" onPress={() => void act('hotReload')}>Reload</Button>
          <Button variant="outline" icon="refresh" onPress={() => void act('hotRestart')}>Restart</Button>
          <Button variant="outline" tone="danger" icon="stop" onPress={() => void act('stop')}>Stop</Button>
          <Button variant="ghost" onPress={() => void act('rerun')}>Rerun</Button>
        </Row>
      </Stack>
    )
  }
  return (
    <Row gap="xs" wrap>
      <Button icon="play" onPress={() => void act('run')}>Run</Button>
      <Button variant="outline" onPress={() => void act('runProfile')}>Profile</Button>
      <Button variant="outline" onPress={() => void act('runRelease')}>Release</Button>
      <Button variant="ghost" onPress={() => void act('attach')}>Attach</Button>
    </Row>
  )
}

function Devices() {
  const list = read(devices)
  const chosen = read(selected)
  const { platforms } = read(project)
  // As in the Dart-Code device picker: emulators that are not already running, as "Offline Emulators".
  const running = new Set(list.map((d) => d.emulatorId).filter(Boolean))
  const offline = read(emulators).filter((e) => !running.has(e.id))
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Heading>Devices</Heading>
        <IconButton icon="refresh" label="Refresh devices" onPress={() => void refreshDevices()} />
      </Row>
      {list.length === 0 ? <Text muted>Connect a device or enable a platform</Text> : null}
      <List label="Devices">
        {list.map((d) => (
          <ListItem
            key={d.id}
            icon={DEVICE_ICONS[d.platformType ?? ''] ?? 'terminal'}
            title={d.name}
            current={d.id === chosen}
            onPress={() => void pick(d.id)}
          />
        ))}
        {platforms.map((p) => (
          <ListItem key={p} title={`Enable ${p} for this project`} onPress={() => void enablePlatform(p)} />
        ))}
      </List>
      {offline.length > 0 ? (
        <>
          <Text muted size="xs">Offline Emulators</Text>
          <List label="Offline emulators">
            {offline.map((e) => (
              <ListItem key={e.id} icon="play" title={e.name} description={e.platform} onPress={() => void launchEmulator(e.id)} />
            ))}
          </List>
        </>
      ) : null}
      <Collapsible title="New emulator">
        <Emulators />
      </Collapsible>
    </Stack>
  )
}

function DevTools() {
  const running = read(session) !== null
  const { extensions } = read(project)
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Heading>DevTools</Heading>
        <IconButton icon="open-external" label="Open DevTools in the browser" onPress={() => void act('openDevTools')} />
      </Row>
      <Grid columns={2} gap="xs">
        {[0, 1].map((column) => (
          <List key={column} label={column === 0 ? 'DevTools pages' : 'More DevTools pages'}>
            {DEVTOOLS_PAGES.filter((_, i) => i % 2 === column).map((p) => (
              <ListItem
                key={p.id}
                icon={p.icon}
                title={p.title}
                disabled={p.needsSession && !running}
                onPress={() => void openDevTools(p.id)}
              />
            ))}
          </List>
        ))}
      </Grid>
      {extensions.length > 0 ? (
        <>
          <Heading>DevTools Extensions</Heading>
          <List label="DevTools extensions">
            {extensions.map((name) => (
              <ListItem key={name} icon="puzzle" title={name} disabled={!running} onPress={() => void openDevTools(`${name}_ext`)} />
            ))}
          </List>
        </>
      ) : null}
    </Stack>
  )
}

type Tool = { id: string; title: string; icon: string }

// What the Dart-Code extension spreads over the debug toolbar, the palette and the Problems and Dependencies
// views. Orca has none of those, so each group sits in its section of the page.
const TOOL_GROUPS: Record<'debug' | 'project' | 'sdk', Tool[]> = {
  debug: [
      { id: 'inspectWidget', title: 'Inspect Widget', icon: 'search' },
      { id: 'cancelInspectWidget', title: 'Cancel Inspect', icon: 'close' },
      { id: 'debugPaint', title: 'Debug Paint', icon: 'edit' },
      { id: 'repaintRainbow', title: 'Repaint Rainbow', icon: 'edit' },
      { id: 'slowAnimations', title: 'Slow Animations', icon: 'pause' },
      { id: 'debugBanner', title: 'Debug Banner', icon: 'flag' },
      { id: 'paintBaselines', title: 'Baselines', icon: 'code' },
      { id: 'performanceOverlay', title: 'Perf Overlay', icon: 'activity' },
      { id: 'overridePlatform', title: 'Platform', icon: 'layers' },
      { id: 'toggleBrightness', title: 'Brightness', icon: 'star' },
      { id: 'screenshot', title: 'Screenshot', icon: 'download' },
      { id: 'dumpWidgets', title: 'Widget Tree', icon: 'file-text' },
      { id: 'dumpRenderTree', title: 'Render Tree', icon: 'file-text' }
  ],
  project: [
      { id: 'pubGet', title: 'Pub Get', icon: 'download' },
      { id: 'pubGetAll', title: 'Pub Get (all)', icon: 'download' },
      { id: 'pubUpgrade', title: 'Pub Upgrade', icon: 'upload' },
      { id: 'pubOutdated', title: 'Pub Outdated', icon: 'info' },
      { id: 'pubAdd', title: 'Pub Add', icon: 'add' },
      { id: 'pubAddDev', title: 'Pub Add (dev)', icon: 'add' },
      { id: 'buildRunner', title: 'build_runner', icon: 'hammer' },
      { id: 'genL10n', title: 'Gen L10n', icon: 'globe' },
      { id: 'clean', title: 'Clean', icon: 'delete' },
      { id: 'cleanAll', title: 'Clean (all)', icon: 'delete' },
      { id: 'dartdoc', title: 'Dart Doc', icon: 'book' }
  ],
  sdk: [
      { id: 'createProject', title: 'Create Project', icon: 'add' },
      { id: 'doctor', title: 'Flutter Doctor', icon: 'check' },
      { id: 'upgrade', title: 'Flutter Upgrade', icon: 'download' },
      { id: 'widgetPreview', title: 'Widget Preview', icon: 'layers' },
      { id: 'openInXcode', title: 'Open in Xcode', icon: 'code' },
      { id: 'openInAndroidStudio', title: 'Open in Android Studio', icon: 'code' },
      { id: 'copyVmServiceUri', title: 'Copy VM URI', icon: 'copy' },
      { id: 'copyDtdUri', title: 'Copy DTD URI', icon: 'copy' }
  ]
}

// Two columns, like the DevTools pages above.
function ToolList({ tools }: { tools: Tool[] }) {
  return (
    <Grid columns={2} gap="xs">
      {[0, 1].map((column) => (
        <List key={column} label={column === 0 ? 'Tools' : 'More tools'}>
          {tools
            .filter((_, i) => i % 2 === column)
            .map((t) => (
              <ListItem key={t.id} icon={t.icon} title={t.title} onPress={() => void act(t.id)} />
            ))}
        </List>
      ))}
    </Grid>
  )
}

function Problems() {
  const list = read(problems)
  if (list === null) return null
  return (
    <List label="Problems">
      {list.slice(0, 50).map((p, i) => (
        <ListItem
          key={`${p.file}:${p.line}:${i}`}
          icon={p.severity === 'error' ? 'error' : p.severity === 'warning' ? 'warning' : 'info'}
          title={p.message}
          description={`${p.display}:${p.line}`}
          onPress={() => void openProblem(p.file)}
        />
      ))}
    </List>
  )
}

// Everything that is not running the app, one collapsed section per task.
function Sections() {
  return (
    <Stack gap="xs">
      <Collapsible title="Debug" description="DevTools, widget tree, device log, toggles">
        <Stack gap="sm">
          <DevTools />
          <Collapsible title="Widget tree">
            <Widgets />
          </Collapsible>
          <Collapsible title="Device log">
            <DeviceLog />
          </Collapsible>
          <Collapsible title="Visual toggles and dumps">
            <ToolList tools={TOOL_GROUPS.debug} />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="Tests" description="Run, rerun failed, coverage">
        <Tests />
      </Collapsible>
      <Collapsible title="Build" description="APK, App Bundle, IPA, web, desktop">
        <Build />
      </Collapsible>
      <Collapsible title="Project" description="Packages, problems, code generation">
        <Stack gap="sm">
          <List label="Problem tools">
            <ListItem icon="search" title="Analyze" onPress={() => void analyze()} />
            <ListItem icon="wrench" title="Dart Fix" onPress={() => void act('fixApply')} />
            <ListItem icon="code" title="Dart Format" onPress={() => void act('format')} />
          </List>
          <Problems />
          <Collapsible title="Dependencies">
            <Dependencies />
          </Collapsible>
          <ToolList tools={TOOL_GROUPS.project} />
        </Stack>
      </Collapsible>
      <Collapsible title="Flutter SDK" description="Doctor, upgrade, FVM versions">
        <Stack gap="sm">
          <ToolList tools={TOOL_GROUPS.sdk} />
          <Collapsible title="Flutter version (FVM)">
            <FlutterVersions />
          </Collapsible>
        </Stack>
      </Collapsible>
    </Stack>
  )
}

export default function Panel() {
  const last = read(result)
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading>Flutter for Orca</Heading>
        {/* Orca shows tooltips only on buttons, whose padding would indent the text, so the icon holds it. */}
        <Row gap="xs" align="center">
          <Text muted size="xs">(unofficial) by community</Text>
          <IconButton icon="info" label="Contributors" tooltip={CONTRIBUTORS.join(', ')} variant="ghost" size="sm" />
        </Row>
      </Stack>
      {last ? <Text tone={last.tone}>{last.text}</Text> : null}
      <Configurations onAppChange={appChanged} />
      <RunControls />
      <Devices />
      <Sections />
    </Stack>
  )
}
