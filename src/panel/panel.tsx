// The Flutter Sidebar of the Dart-Code extension, drawn with Orca components: Debug Sessions, Devices,
// DevTools and DevTools Extensions, in that order, then Flutter Tools. Orca panels have no header actions, so the
// three buttons of the original header (new project, DevTools, doctor) live in the sections instead.
import { Heading, IconButton, Row, Stack, Text, plugin, read } from 'orca'
import { refreshBuildTargets } from './build'
import { result } from './common'
import { Configurations, isEditing, refreshConfigurations } from './configuration'
import { DebugSessions } from './debug-sessions'
import { applyLog } from './device-log'
import { Devices, refreshDevices, refreshEmulators, refreshProject } from './devices'
import { DevTools } from './devtools'
import { FlutterTools } from './flutter-tools'
import { applySnapshot } from './snapshot'
import { applyTests, refreshTests } from './tests'

// Everyone with commits in the repository; src/manifest.test.mjs keeps it in step with git.
const CONTRIBUTORS = ['Tiago Danin', 'Sergio Malkin', 'Josue Erazo']

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: { subscriptions: unknown[] }): void {
  ctx.subscriptions.push(plugin.on('flutter.state', applySnapshot))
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
      {/* The form takes the page, so it shows wherever it was opened from. */}
      {isEditing() ? (
        <Configurations onAppChange={appChanged} />
      ) : (
        <>
          <Configurations onAppChange={appChanged} />
          <DebugSessions />
          <Devices />
          <DevTools />
          <FlutterTools />
        </>
      )}
    </Stack>
  )
}
