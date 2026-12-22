// What the Dart IDE editor takes from CodeMirror. scripts/bundle-codemirror.sh bundles it into
// src/editor/codemirror.js, because an Orca editor frame cannot import npm packages.
export { basicSetup } from 'codemirror'
export { EditorState, StateEffect, StateField, RangeSet } from '@codemirror/state'
export { EditorView, keymap, gutter, GutterMarker, Decoration, hoverTooltip } from '@codemirror/view'
export { indentUnit, StreamLanguage, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
export { autocompletion, acceptCompletion, snippet, snippetCompletion } from '@codemirror/autocomplete'
export { indentWithTab } from '@codemirror/commands'
export { setDiagnostics, lintGutter } from '@codemirror/lint'
export { dart } from '@codemirror/legacy-modes/mode/clike'
export { tags } from '@lezer/highlight'
