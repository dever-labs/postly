import { ipcMain } from 'electron'
import { duplicateEnvironment, duplicateFolder, duplicateRequest } from '../services/duplicate'

const HANDLERS = { requests: duplicateRequest, folders: duplicateFolder, environments: duplicateEnvironment }

export function registerDuplicateHandlers(): void {
  for (const [kind, duplicate] of Object.entries(HANDLERS)) {
    ipcMain.handle(`postly:${kind}:duplicate`, async (_, args: { id: string }) => {
      try { return { data: duplicate(args.id) } } catch (err) { return { error: err instanceof Error ? err.message : String(err) } }
    })
  }
}
