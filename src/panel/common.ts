// Shared by the panel's sections: the message line at the top, and requests that report into it.
import { atom, plugin, set } from 'orca'

export const result = atom<{ tone: 'success' | 'danger'; text: string } | null>(null)

export function fail(error: unknown): void {
  set(result, { tone: 'danger', text: error instanceof Error ? error.message : String(error) })
}

export async function guarded(work: () => Promise<string | void>): Promise<void> {
  try {
    const message = await work()
    set(result, message ? { tone: 'success', text: message } : null)
  } catch (error) {
    fail(error)
  }
}

// 120 s is the longest a request may wait: Pub Get for All Projects and starting DevTools take longer than the 30 s default.
export const ask = (name: string, input: Record<string, unknown> = {}, timeoutMs = 120000) =>
  guarded(async () => (await plugin.request(name, input, { timeoutMs })).message)

// Runs a command of the palette by its id, without the `flutter.` prefix.
export const act = (id: string) => ask('flutter.do', { id })
