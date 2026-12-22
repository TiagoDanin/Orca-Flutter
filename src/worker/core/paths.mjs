import { isAbsolute, relative, resolve, sep } from 'node:path'

// The panel sends file paths, so the worker only opens files inside the workspace.
export function isInside(root, file) {
  const rel = relative(resolve(root), resolve(file))
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

// `file` relative to `root`, with forward slashes on every system.
export const relativePath = (root, file) => relative(root, file).replaceAll('\\', '/')
