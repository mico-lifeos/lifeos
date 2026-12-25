// One file with everything: from Settings, at the end of the week, and when the app itself cannot be shown.
import type { Backend } from '../data/backend'
import { backupMessage, exportAll } from '../data/portability'
import { platform } from '../platform'
import { toast } from '../ui/toast'

export async function saveBackup(backend: Backend, day: string) {
  try {
    const all = await exportAll(backend)
    if (await platform().save(`lifeos-export-${day}.json`, JSON.stringify(all, null, 2), 'application/json')) toast({ message: backupMessage(all), tone: all.damaged ? 'error' : 'info', duration: all.damaged ? 0 : undefined })
  } catch (e) { toast({ tone: 'error', message: `The backup was not saved: ${e instanceof Error ? e.message : e}` }) }
}
