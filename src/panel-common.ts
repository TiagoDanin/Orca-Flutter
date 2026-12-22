// State shared by the panel's tabs: the message line at the top and how a request reports into it.
import { atom, set } from 'orca'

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
