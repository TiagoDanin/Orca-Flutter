// Snippets and types of the Dart IDE editor. Positions are LSP's: line and UTF-16 column, both from 0.
export type Position = { line: number; character: number }
export type TextEdit = { range: { start: Position; end: Position }; newText: string }

// `|` marks where the cursor ends up. Bodies follow the Dart-Code snippets.
export const SNIPPETS: Record<string, string> = {
  stless: `class | extends StatelessWidget {
  const ({super.key});

  @override
  Widget build(BuildContext context) {
    return const Placeholder();
  }
}`,
  stful: `class | extends StatefulWidget {
  const ({super.key});

  @override
  State<> createState() => _State();
}

class _State extends State<> {
  @override
  Widget build(BuildContext context) {
    return const Placeholder();
  }
}`,
  stanim: `class | extends StatefulWidget {
  const ({super.key});

  @override
  State<> createState() => _State();
}

class _State extends State<> with SingleTickerProviderStateMixin {
  late AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return const Placeholder();
  }
}`,
  initS: `@override
void initState() {
  super.initState();
  |
}`,
  dis: `@override
void dispose() {
  |
  super.dispose();
}`,
  build: `@override
Widget build(BuildContext context) {
  return |;
}`,
  main: `void main() {
  |
}`,
  fori: `for (var i = 0; i < |; i++) {
}`,
  trycatch: `try {
  |
} catch (error) {
  rethrow;
}`
}

// CodeMirror writes the cursor stop as `${}`.
export const snippetTemplate = (name: string): string => SNIPPETS[name].replace('|', '${}')
