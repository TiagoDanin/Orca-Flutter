// Breakpoints, stepping and variables over the Dart VM service, for the Dart IDE editor. DevTools has a full
// debugger; this is the part that belongs next to the code.
import { pathToFileURL } from 'node:url'
import { vmWsUrl } from '../devtools/vm-service.mjs'

const PAUSED = new Set(['PauseBreakpoint', 'PauseException', 'PauseInterrupted', 'PauseExit', 'PausePostRequest'])

function connect(uri, onEvent, onClose) {
  const url = vmWsUrl(uri)
  if (!url) return Promise.reject(new Error('No VM service. Run the app in debug mode first.'))
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    let next = 1
    const pending = new Map()
    socket.addEventListener('error', () => reject(new Error(`Could not connect to the VM service at ${url}`)))
    socket.addEventListener('close', () => {
      for (const { fail } of pending.values()) fail(new Error('VM service connection closed'))
      pending.clear()
      onClose()
    })
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.method === 'streamNotify') return void onEvent(message.params.event)
      const waiting = pending.get(message.id)
      if (!waiting) return
      pending.delete(message.id)
      if (message.error) waiting.fail(new Error(message.error.data?.details ?? message.error.message))
      else waiting.ok(message.result)
    })
    socket.addEventListener('open', () =>
      resolve({
        call: (method, params = {}) =>
          new Promise((ok, fail) => {
            const id = next++
            pending.set(id, { ok, fail })
            socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
          }),
        close: () => socket.close()
      })
    )
  })
}

const describeValue = (value) =>
  value?.valueAsString !== undefined
    ? String(value.valueAsString).slice(0, 300)
    : value?.kind === 'List' || value?.kind === 'Map' || value?.kind === 'Set'
      ? `${value.class?.name ?? value.kind} (${value.length})`
      : (value?.class?.name ?? value?.name ?? value?.type ?? 'unknown')

export function createDebugger(onChange) {
  let client = null
  let connectedTo = null
  let paused = null // { isolateId, reason, frames }
  const wanted = new Map() // file path -> Set of lines
  const placed = new Map() // `${isolateId} ${file}:${line}` -> breakpoint id
  const files = new Map() // script uri -> file path

  const state = () => ({
    connected: client !== null,
    paused: paused && { reason: paused.reason, frames: paused.frames },
    breakpoints: Object.fromEntries([...wanted].map(([file, lines]) => [file, [...lines].sort((a, b) => a - b)]))
  })
  const changed = () => onChange(state())

  // The VM knows the app's own libraries by `package:` uri, not by file.
  async function scriptUri(isolateId, file) {
    const fileUri = pathToFileURL(file).toString()
    const found = await client.call('lookupPackageUris', { isolateId, uris: [fileUri] }).catch(() => null)
    const uri = found?.uris?.[0] ?? fileUri
    files.set(uri, file)
    return uri
  }

  async function place(isolateId, file, line) {
    const key = `${isolateId} ${file}:${line}`
    if (placed.has(key)) return
    const breakpoint = await client.call('addBreakpointWithScriptUri', { isolateId, scriptUri: await scriptUri(isolateId, file), line })
    placed.set(key, breakpoint.id)
  }

  const isolates = async () => (await client.call('getVM')).isolates ?? []

  // Sets everything up in an isolate: the first one, or the new one of a hot restart.
  async function prepare(isolateId) {
    await client.call('setIsolatePauseMode', { isolateId, exceptionPauseMode: 'Unhandled' }).catch(() => {})
    for (const [file, lines] of wanted) for (const line of lines) await place(isolateId, file, line).catch(() => {})
  }

  async function filePath(isolateId, uri) {
    if (files.has(uri)) return files.get(uri)
    const found = uri.startsWith('package:')
      ? await client.call('lookupResolvedPackageUris', { isolateId, uris: [uri] }).catch(() => null)
      : null
    return found?.uris?.[0] ?? uri
  }

  async function onPause(event) {
    const isolateId = event.isolate.id
    const stack = await client.call('getStack', { isolateId, limit: 20 })
    const frames = []
    for (const frame of stack.frames ?? []) {
      const uri = frame.location?.script?.uri ?? ''
      let line = frame.location?.line ?? null
      if (line === null && frame.location?.script?.id) {
        const script = await client.call('getObject', { isolateId, objectId: frame.location.script.id }).catch(() => null)
        line = script?.tokenPosTable?.find((row) => row.slice(1).some((v, i) => i % 2 === 0 && v === frame.location.tokenPos))?.[0] ?? null
      }
      frames.push({
        index: frame.index,
        name: frame.code?.name ?? frame.function?.name ?? '?',
        file: await filePath(isolateId, uri),
        line,
        variables: (frame.vars ?? []).slice(0, 40).map((v) => ({ name: v.name, value: describeValue(v.value) }))
      })
    }
    const reason = event.kind === 'PauseException' ? `Exception: ${describeValue(event.exception)}` : event.kind.replace('Pause', '')
    paused = { isolateId, reason, frames }
    changed()
  }

  async function onEvent(event) {
    try {
      if (PAUSED.has(event.kind)) await onPause(event)
      else if (event.kind === 'Resume') {
        if (paused?.isolateId === event.isolate.id) paused = null
        changed()
      } else if (event.kind === 'IsolateRunnable') await prepare(event.isolate.id)
    } catch {
      // the isolate went away while we were reading it
    }
  }

  async function attach(uri) {
    if (client && connectedTo === uri) return state()
    client?.close()
    const next = await connect(uri, onEvent, () => {
      if (client !== next) return
      client = null
      paused = null
      placed.clear()
      changed()
    })
    client = next
    connectedTo = uri
    placed.clear()
    for (const stream of ['Debug', 'Isolate']) await client.call('streamListen', { streamId: stream }).catch(() => {})
    for (const { id } of await isolates()) await prepare(id)
    changed()
    return state()
  }

  async function toggleBreakpoint(file, line) {
    const lines = wanted.get(file) ?? new Set()
    const remove = lines.has(line)
    if (remove) lines.delete(line)
    else lines.add(line)
    if (lines.size) wanted.set(file, lines)
    else wanted.delete(file)
    if (client) {
      for (const { id: isolateId } of await isolates()) {
        const key = `${isolateId} ${file}:${line}`
        if (!remove) await place(isolateId, file, line)
        else if (placed.has(key)) {
          await client.call('removeBreakpoint', { isolateId, breakpointId: placed.get(key) }).catch(() => {})
          placed.delete(key)
        }
      }
    }
    changed()
    return state()
  }

  // step: undefined continues; 'Over', 'Into' and 'Out' step.
  async function resume(step) {
    if (!paused) throw new Error('The app is not paused')
    if (step && !['Over', 'Into', 'Out'].includes(step)) throw new Error(`Unknown step: ${step}`)
    await client.call('resume', { isolateId: paused.isolateId, ...(step ? { step } : {}) })
  }

  async function pause() {
    if (!client) throw new Error('The debugger is not attached')
    const [isolate] = await isolates()
    if (isolate) await client.call('pause', { isolateId: isolate.id })
  }

  async function evaluate(expression, frameIndex = 0) {
    if (!paused) throw new Error('The app is not paused')
    const result = await client.call('evaluateInFrame', { isolateId: paused.isolateId, frameIndex, expression })
    return describeValue(result)
  }

  // Leaves the app running: its breakpoints would otherwise pause it with nobody to resume.
  async function detach() {
    if (!client) return
    const closing = client
    for (const [key, breakpointId] of placed) {
      await closing.call('removeBreakpoint', { isolateId: key.split(' ')[0], breakpointId }).catch(() => {})
    }
    if (paused) await closing.call('resume', { isolateId: paused.isolateId }).catch(() => {})
    client = null
    paused = null
    placed.clear()
    closing.close()
    changed()
  }

  return { attach, detach, toggleBreakpoint, resume, pause, evaluate, state }
}
