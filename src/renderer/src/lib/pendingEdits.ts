/** Inputs that store their value with a delay register here, so sending, saving or switching never uses an old value. */
const pending = new Set<() => void>()

export function addPendingEdit(flush: () => void): () => void {
  pending.add(flush)
  return () => { pending.delete(flush) }
}

export function flushPendingEdits(): void {
  for (const flush of [...pending]) flush()
}
