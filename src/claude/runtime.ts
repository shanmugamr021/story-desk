// Story Desk as a Claude page: Claude's own storage, Claude, voice and dictation stand in for Firebase and the linked pages.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const IN_CLAUDE = import.meta.env.MODE === 'claude'
const caps = new Map<string, Promise<any>>()
/** A Claude capability (db, sample, tts, dictation, mcp, user), or null when this view can't run it. */
export function cap<T = any>(name: string): Promise<T | null> {
  if (!IN_CLAUDE) return Promise.resolve(null)
  let p = caps.get(name)
  if (!p) {
    const c = (globalThis as any).claude
    p = c?.use ? Promise.resolve(c.use(name)).catch(() => null) : Promise.resolve(null)
    caps.set(name, p)
  }
  return p as Promise<T | null>
}
