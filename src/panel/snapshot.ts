// The worker's state as the panel shows it, posted on every change.
import { atom, set } from 'orca'
import { configuration } from './configuration'

export type Snapshot = {
  device: { id: string; name: string } | null
  configuration: string | null
  state: string
  session: { title: string; device: string | null } | null
}

export const selectedDevice = atom<string | null>(null)
export const session = atom<Snapshot['session']>(null)

export function applySnapshot(snapshot: Snapshot): void {
  set(selectedDevice, snapshot.device?.id ?? null)
  set(configuration, snapshot.configuration ?? null)
  set(session, snapshot.session ?? null)
}
