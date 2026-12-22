// What the Dart-Code extension spreads over the debug toolbar, the palette and the Problems, Testing and
// Dependencies views. Orca has none of those, so they are grouped here, collapsed, under one heading.
import { Collapsible, Grid, Heading, List, ListItem, Stack } from 'orca'
import { Build } from './build'
import { act } from './common'
import { newConfiguration } from './configuration'
import { Dependencies } from './dependencies'
import { DeviceLog } from './device-log'
import { FlutterVersions } from './flutter-versions'
import { Problems } from './problems'
import { Tests } from './tests'
import { Widgets } from './widgets'

type Tool = { id: string; title: string; icon: string }

const TOOL_GROUPS: Record<'run' | 'debug' | 'project' | 'sdk', Tool[]> = {
  run: [
    { id: 'run', title: 'Run', icon: 'play' },
    { id: 'runProfile', title: 'Profile', icon: 'gauge' },
    { id: 'runRelease', title: 'Release', icon: 'rocket' },
    { id: 'attach', title: 'Attach', icon: 'link' },
    { id: 'rerun', title: 'Rerun', icon: 'refresh' }
  ],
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

// Two columns, like the DevTools pages.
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

export function FlutterTools() {
  return (
    <Stack gap="xs">
      <Heading>Flutter Tools</Heading>
      <Collapsible title="Run" defaultOpen>
        <ToolList tools={TOOL_GROUPS.run} />
      </Collapsible>
      <Collapsible title="Debug">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.debug} />
          <Collapsible title="Widget tree">
            <Widgets />
          </Collapsible>
          <Collapsible title="Device log">
            <DeviceLog />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="Project">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.project} />
          <List label="Configuration tools">
            <ListItem icon="add" title="New launch configuration" onPress={newConfiguration} />
          </List>
          <Collapsible title="Dependencies">
            <Dependencies />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="Tests">
        <Tests />
      </Collapsible>
      <Collapsible title="Build">
        <Build />
      </Collapsible>
      <Collapsible title="SDK">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.sdk} />
          <Collapsible title="Flutter version (FVM)">
            <FlutterVersions />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="Problems">
        <Problems />
      </Collapsible>
    </Stack>
  )
}
