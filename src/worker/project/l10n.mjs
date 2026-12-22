// Which project `flutter gen-l10n` runs in after an `.arb` file is saved (Dart-Code
// generate_localizations_on_save_handler.ts): the closest pubspec.yaml, if it is a Flutter one.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const isFlutterPubspec = (text) => /^\s+sdk:\s*flutter\s*$/m.test(text)

export function localizationProject(file) {
  if (!file.endsWith('.arb') || file.split(/[\\/]/).includes('.dart_tool')) return null
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    try {
      return isFlutterPubspec(readFileSync(join(dir, 'pubspec.yaml'), 'utf8')) ? dir : null
    } catch {
      if (dirname(dir) === dir) return null
    }
  }
}
