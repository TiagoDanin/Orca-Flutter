import { spawn } from 'node:child_process'

export function copyToClipboard(value) {
  const [command, args] = { darwin: ['pbcopy', []], win32: ['clip', []] }[process.platform] ?? ['xclip', ['-selection', 'clipboard']]
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`))))
    child.stdin.end(value)
  })
}
