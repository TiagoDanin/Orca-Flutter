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
    { id: 'run', title: '运行', icon: 'play' },
    { id: 'runProfile', title: '性能模式', icon: 'gauge' },
    { id: 'runRelease', title: '发布模式', icon: 'rocket' },
    { id: 'attach', title: '附加到已运行', icon: 'link' },
    { id: 'rerun', title: '重新运行', icon: 'refresh' }
  ],
  debug: [
    { id: 'inspectWidget', title: '检查 Widget', icon: 'search' },
    { id: 'cancelInspectWidget', title: '取消检查', icon: 'close' },
    { id: 'debugPaint', title: '调试绘制', icon: 'edit' },
    { id: 'repaintRainbow', title: '重绘彩虹', icon: 'edit' },
    { id: 'slowAnimations', title: '慢速动画', icon: 'pause' },
    { id: 'debugBanner', title: '调试横幅', icon: 'flag' },
    { id: 'paintBaselines', title: '基线', icon: 'code' },
    { id: 'performanceOverlay', title: '性能叠加层', icon: 'activity' },
    { id: 'overridePlatform', title: '平台', icon: 'layers' },
    { id: 'toggleBrightness', title: '亮度', icon: 'star' },
    { id: 'screenshot', title: '截图', icon: 'download' },
    { id: 'dumpWidgets', title: 'Widget 树', icon: 'file-text' },
    { id: 'dumpRenderTree', title: '渲染树', icon: 'file-text' }
  ],
  project: [
    { id: 'pubGet', title: 'pub get', icon: 'download' },
    { id: 'pubGetAll', title: 'pub get（全部项目）', icon: 'download' },
    { id: 'pubUpgrade', title: 'pub upgrade', icon: 'upload' },
    { id: 'pubOutdated', title: 'pub outdated', icon: 'info' },
    { id: 'pubAdd', title: 'pub add', icon: 'add' },
    { id: 'pubAddDev', title: 'pub add（开发依赖）', icon: 'add' },
    { id: 'buildRunner', title: 'build_runner', icon: 'hammer' },
    { id: 'genL10n', title: '生成 L10n', icon: 'globe' },
    { id: 'clean', title: '清理', icon: 'delete' },
    { id: 'cleanAll', title: '清理（全部项目）', icon: 'delete' },
    { id: 'dartdoc', title: '生成文档（dart doc）', icon: 'book' }
  ],
  sdk: [
    { id: 'createProject', title: '创建项目', icon: 'add' },
    { id: 'doctor', title: 'Flutter Doctor（环境检查）', icon: 'check' },
    { id: 'upgrade', title: '升级 Flutter', icon: 'download' },
    { id: 'widgetPreview', title: 'Widget 预览', icon: 'layers' },
    { id: 'openInXcode', title: '在 Xcode 中打开', icon: 'code' },
    { id: 'openInAndroidStudio', title: '在 Android Studio 中打开', icon: 'code' },
    { id: 'copyVmServiceUri', title: '复制 VM URI', icon: 'copy' },
    { id: 'copyDtdUri', title: '复制 DTD URI', icon: 'copy' }
  ]
}

// Two columns, like the DevTools pages.
function ToolList({ tools }: { tools: Tool[] }) {
  return (
    <Grid columns={2} gap="xs">
      {[0, 1].map((column) => (
        <List key={column} label={column === 0 ? '工具' : '更多工具'}>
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
      <Heading>Flutter 工具</Heading>
      <Collapsible title="运行" defaultOpen>
        <ToolList tools={TOOL_GROUPS.run} />
      </Collapsible>
      <Collapsible title="调试">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.debug} />
          <Collapsible title="Widget 树">
            <Widgets />
          </Collapsible>
          <Collapsible title="设备日志">
            <DeviceLog />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="项目">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.project} />
          <List label="配置工具">
            <ListItem icon="add" title="新建启动配置" onPress={newConfiguration} />
          </List>
          <Collapsible title="依赖">
            <Dependencies />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="测试">
        <Tests />
      </Collapsible>
      <Collapsible title="构建">
        <Build />
      </Collapsible>
      <Collapsible title="SDK">
        <Stack gap="xs">
          <ToolList tools={TOOL_GROUPS.sdk} />
          <Collapsible title="Flutter 版本（FVM）">
            <FlutterVersions />
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible title="问题">
        <Problems />
      </Collapsible>
    </Stack>
  )
}
