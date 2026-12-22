// The panel's editor for `.vscode/launch.json` entries. Only the edited entry is rewritten, so the rest of the
// file keeps its comments and layout. Pure, so it is unit tested.
import { pickFlags } from '../core/shell.mjs'
import { validDeviceId } from '../devices/device-list.mjs'
import { parseJsonc } from './launch-json.mjs'

// The span of every object of the top level `configurations` array, and where that array and the root open.
function scan(text) {
  const spans = []
  let depth = 0
  let key = null
  let lastString = null
  let array = null
  let root = null
  let inArray = false
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 1
    } else if (c === '"') {
      let end = i + 1
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      lastString = text.slice(i + 1, end)
      i = end
    } else if (c === ':') key = lastString
    else if (c === '{' || c === '[') {
      if (depth === 0) root = i
      if (c === '[' && depth === 1 && key === 'configurations') {
        inArray = true
        array = i
      }
      if (c === '{' && inArray && depth === 2) start = i
      depth++
    } else if (c === '}' || c === ']') {
      depth--
      if (c === '}' && inArray && depth === 2) spans.push([start, i + 1])
      if (c === ']' && depth === 1) inArray = false
    }
  }
  return { spans, array, root }
}

const isDart = (entry) => typeof entry?.type === 'string' && /^(dart|flutter)$/i.test(entry.type)
const lines = (text) => String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)

const FORM_FLAGS = ['--flavor', '--dart-define']

function valuesOf(args, flag) {
  const found = pickFlags(args, [flag])
  const values = []
  for (let i = 0; i < found.length; i++) {
    if (found[i].includes('=')) values.push(found[i].slice(found[i].indexOf('=') + 1))
    else if (i + 1 < found.length) values.push(found[++i])
  }
  return values
}

// The form of an entry as the file has it (`{}` for a new one). `toolArgs` are kept as they are, not edited.
export function toForm(entry = {}) {
  const args = Array.isArray(entry.args) ? entry.args.filter((a) => typeof a === 'string') : []
  return {
    name: entry.name ?? '',
    program: entry.program ?? '',
    flavor: valuesOf(args, '--flavor').at(-1) ?? '',
    dartDefines: valuesOf(args, '--dart-define').join('\n'),
    cwd: entry.cwd ?? '',
    env: Object.entries(entry.env ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'),
    deviceId: entry.deviceId ?? '',
    args: pickFlags(args, FORM_FLAGS, { drop: true }).join('\n')
  }
}

// Turns the panel's form into the entry to write. The form is input from outside, so it is checked here.
function toEntry(form, original = {}) {
  const text = (key) => {
    const value = String(form?.[key] ?? '').trim()
    if (/[\u0000-\u001f]/.test(value)) throw new Error(`Invalid characters in ${key}`)
    return value
  }
  const name = text('name')
  if (!name) throw new Error('Give the configuration a name')
  const flavor = text('flavor')
  if (flavor && !/^[A-Za-z0-9_-]+$/.test(flavor)) throw new Error(`Invalid flavor: ${flavor}`)
  const deviceId = text('deviceId')
  if (deviceId && !validDeviceId(deviceId)) throw new Error(`Invalid device id: ${deviceId}`)
  const pairs = (value, label, pattern) =>
    lines(value).map((line) => {
      const match = pattern.exec(line)
      if (!match) throw new Error(`${label} must be one KEY=value per line: ${line}`)
      return [match[1], match[2]]
    })
  const env = Object.fromEntries(pairs(form.env, 'Environment', /^([A-Za-z_]\w*)=(.*)$/))
  const defines = pairs(form.dartDefines, 'Dart defines', /^([^=\s]+)=(.*)$/).map(([k, v]) => `--dart-define=${k}=${v}`)
  const args = [...lines(form.args), ...(flavor ? ['--flavor', flavor] : []), ...defines]
  const entry = { ...original, name, request: original.request ?? 'launch', type: original.type ?? 'dart' }
  const fields = { program: text('program'), cwd: text('cwd'), deviceId, env: Object.keys(env).length ? env : '', args: args.length ? args : '' }
  for (const [key, value] of Object.entries(fields)) {
    if (value) entry[key] = value
    else delete entry[key]
  }
  return entry
}

const indented = (entry, indent) => JSON.stringify(entry, null, 2).replaceAll('\n', `\n${indent}`)

// The new text of launch.json with the form saved over the entry named `original`, or appended when null.
export function saveConfiguration(text, original, form) {
  if (!text?.trim()) return JSON.stringify({ version: '0.2.0', configurations: [toEntry(form)] }, null, 2) + '\n'
  const parsed = parseJsonc(text) // a file that does not parse is never rewritten
  const { spans, array, root } = scan(text)
  const entries = spans.map(([from, to]) => parseJsonc(text.slice(from, to)))
  const at = original === null ? -1 : entries.findIndex((e) => isDart(e) && e.name === original)
  if (original !== null && at < 0) throw new Error(`Launch configuration not found: ${original}`)
  const entry = toEntry(form, entries[at])
  if (entries.some((e, i) => i !== at && isDart(e) && e.name === entry.name)) throw new Error(`There is already a configuration named ${entry.name}`)
  if (at >= 0) {
    const [from, to] = spans[at]
    const indent = /[ \t]*$/.exec(text.slice(0, from))[0]
    return text.slice(0, from) + indented(entry, indent) + text.slice(to)
  }
  // New entries go first, so no comma has to be found after comments at the end of the array.
  if (array === null) {
    if (parsed.configurations !== undefined) throw new Error('"configurations" in launch.json is not an array')
    const comma = Object.keys(parsed).length ? ',' : ''
    return `${text.slice(0, root + 1)}\n  "configurations": [\n    ${indented(entry, '    ')}\n  ]${comma}${text.slice(root + 1)}`
  }
  const comma = spans.length ? ',' : ''
  return `${text.slice(0, array + 1)}\n    ${indented(entry, '    ')}${comma}${text.slice(array + 1)}`
}
