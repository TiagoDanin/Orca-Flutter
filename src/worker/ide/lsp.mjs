// A small client of `dart language-server` (LSP over stdio), for the Dart IDE editor.
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { killTree } from '../core/processes.mjs'

// Content-Length counts bytes, so the stream is framed before it is decoded.
export function frameReader(onMessage) {
  let buffer = Buffer.alloc(0)
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const header = buffer.indexOf('\r\n\r\n')
      if (header < 0) return
      const length = Number(/Content-Length: *(\d+)/i.exec(buffer.subarray(0, header).toString())?.[1])
      const end = header + 4 + (Number.isFinite(length) ? length : 0)
      if (buffer.length < end) return
      const body = buffer.subarray(header + 4, end).toString('utf8')
      buffer = buffer.subarray(end)
      try {
        onMessage(JSON.parse(body))
      } catch {
        // not a message
      }
    }
  }
}

export async function startLanguageServer({ dart, root, onDiagnostics }) {
  const child = spawn(`${dart} language-server --protocol=lsp --client-id=orca-flutter`, {
    cwd: root,
    shell: true,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'ignore']
  })
  let next = 1
  let open = true
  const pending = new Map()
  const versions = new Map() // uri -> { version, text }
  let applied = null // edits the server asked to apply while a command ran

  const send = (message) => {
    if (!open) return
    const body = JSON.stringify({ jsonrpc: '2.0', ...message })
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  const request = (method, params, timeout = 20_000) =>
    new Promise((resolve, reject) => {
      if (!open) return reject(new Error('The Dart language server stopped'))
      const id = next++
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`The Dart language server did not answer ${method}`))
      }, timeout)
      pending.set(id, { resolve, reject, timer })
      send({ id, method, params })
    })
  const stopped = () => {
    open = false
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(new Error('The Dart language server stopped'))
    }
    pending.clear()
  }

  child.on('exit', stopped)
  child.on('error', stopped)
  child.stdin.on('error', () => {})
  child.stdout.on(
    'data',
    frameReader((message) => {
      if (message.method && message.id !== undefined) {
        // A request from the server: it waits for an answer.
        if (message.method === 'workspace/applyEdit') {
          applied?.push(message.params.edit)
          return send({ id: message.id, result: { applied: applied !== null } })
        }
        const result = message.method === 'workspace/configuration' ? (message.params.items ?? []).map(() => ({})) : null
        return send({ id: message.id, result })
      }
      if (message.method === 'textDocument/publishDiagnostics') return onDiagnostics?.(message.params.uri, message.params.diagnostics)
      const waiting = pending.get(message.id)
      if (!waiting) return
      pending.delete(message.id)
      clearTimeout(waiting.timer)
      if (message.error) waiting.reject(new Error(message.error.message))
      else waiting.resolve(message.result)
    })
  )

  await request(
    'initialize',
    {
      processId: process.pid,
      rootUri: pathToFileURL(root).toString(),
      capabilities: {
        workspace: { applyEdit: true, configuration: true, workspaceEdit: { documentChanges: true } },
        textDocument: {
          completion: { completionItem: { snippetSupport: false, resolveSupport: { properties: ['additionalTextEdits'] } } },
          hover: { contentFormat: ['plaintext'] },
          publishDiagnostics: {},
          codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor', 'source'] } } }
        }
      }
    },
    60_000
  )
  send({ method: 'initialized', params: {} })

  return {
    get open() {
      return open
    },
    // Keeps the server's copy of an open document equal to the editor's.
    sync(uri, text) {
      const known = versions.get(uri)
      if (known?.text === text) return
      const version = (known?.version ?? 0) + 1
      versions.set(uri, { version, text })
      if (known) send({ method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } })
      else send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'dart', version, text } } })
    },
    request,
    // Runs a server command and returns the edits it asked to apply.
    async execute(command) {
      applied = []
      try {
        await request('workspace/executeCommand', { command: command.command, arguments: command.arguments })
        return applied
      } finally {
        applied = null
      }
    },
    stop() {
      stopped()
      killTree(child.pid)
    }
  }
}
