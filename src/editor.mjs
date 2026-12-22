// Handlers of the DTD `Editor` services DevTools calls, with the parameter rules and error codes of Dart-Code
// (extensions/dart/src/extension/dart/tooling_daemon.ts). No Orca access, so they are unit tested.
import { fileURLToPath } from 'node:url'

export const DEBUG_SESSION_ID = 'flutter-run'
const INVALID_PARAMS = -32602
const UNSUPPORTED_URI_SCHEME = 144

const fail = (message, code = INVALID_PARAMS) => Object.assign(new Error(message), { code })
const isString = (v) => typeof v === 'string'
const isBoolean = (v) => typeof v === 'boolean'
const isIdentifier = (v) => isString(v) && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v)
const isPosition = (v) => Number.isInteger(v) && v >= 0

function asObject(params, allowOmitted = false) {
  if (allowOmitted && (params === undefined || params === null)) return {}
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw fail('Invalid params: expected a parameter object.')
  return params
}

// `null` counts as omitted.
function optional(params, name, check) {
  const value = Object.hasOwn(params, name) ? params[name] : undefined
  if (value === undefined || value === null) return undefined
  if (!check(value)) throw fail(`Invalid '${name}' parameter.`)
  return value
}

function required(params, name, check) {
  const value = optional(params, name, check)
  if (value === undefined || value === '') throw fail(`Missing '${name}' parameter.`)
  return value
}

export function editorHandlers({ selectDevice, enablePlatform, sendKey, openFile, openDevToolsPage }) {
  const ok = { type: 'Success' }
  // A request for a session that is not the current one does nothing.
  const reload = (key, state) => async (params) => {
    if (required(asObject(params), 'debugSessionId', isString) === DEBUG_SESSION_ID) await sendKey(key, state)
    return ok
  }
  return {
    async selectDevice(params) {
      await selectDevice(optional(asObject(params, true), 'deviceId', isString))
      return ok
    },
    async enablePlatformType(params) {
      await enablePlatform(required(asObject(params), 'platformType', isIdentifier))
      return ok
    },
    hotReload: reload('r', 'reloading'),
    hotRestart: reload('R', 'restarting'),
    async navigateToCode(params) {
      const object = asObject(params)
      const uri = required(object, 'uri', isString)
      // Validated only: Orca's editor.open takes no position.
      optional(object, 'line', isPosition)
      optional(object, 'column', isPosition)
      let url
      try {
        url = new URL(uri)
      } catch {
        throw fail("Invalid 'uri' parameter: expected a valid URI.")
      }
      if (url.protocol !== 'file:') throw fail(`Unsupported URI scheme: ${url.protocol.slice(0, -1)}`, UNSUPPORTED_URI_SCHEME)
      await openFile(fileURLToPath(url))
      return ok
    },
    async openDevToolsPage(params) {
      const object = asObject(params, true)
      await openDevToolsPage({
        page: optional(object, 'page', isIdentifier),
        debugSessionId: optional(object, 'debugSessionId', isString),
        requiresDebugSession: optional(object, 'requiresDebugSession', isBoolean)
      })
      return ok
    }
  }
}
