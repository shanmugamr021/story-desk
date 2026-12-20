// Sync now: read the other version's newest snapshot from Drive, merge it in, then save this version's snapshot.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { IN_CLAUDE, cap } from './claude/runtime'
import { gunzip, gzip, lastSync, mergeIn, saveSyncState, snapshot, syncName, type Snapshot } from './sync'

const DRIVE = 'Google Drive'
/** "Story Desk sync" in My Stories. */
export const SYNC_FOLDER = '1BS_45vPJ6BpKocN5J5jyCDdTwMuVa4fB'
export const ME = IN_CLAUDE ? 'claude' : 'github'
const OTHER = IN_CLAUDE ? 'github' : 'claude'

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0))
/** Finds the file bytes in a Drive connector answer, whatever shape it comes in. */
function bytesOf(r: any): Uint8Array | null {
  const seen = new Set<any>()
  const walk = (x: any): string | null => {
    if (!x || typeof x !== 'object' || seen.has(x)) return null; seen.add(x)
    if (typeof x.blob === 'string') return x.blob
    if (typeof x.content === 'string' && x.content.length > 20 && !/^\(file sent/.test(x.content)) return x.content
    if (typeof x.base64Content === 'string') return x.base64Content
    for (const v of Object.values(x)) { const f = walk(v); if (f) return f }
    return null
  }
  const s = walk(r); return s ? unb64(s) : null
}

/** Old sync copies to move to the trash: keep the newest 7, and everything from the last 14 days. */
export function toClean<T extends { modifiedTime?: string }>(files: T[]): T[] {
  const sorted = [...files].sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)))
  const cutoff = Date.now() - 14 * 864e5
  return sorted.slice(7).filter(f => Date.parse(String(f.modifiedTime)) < cutoff)
}

export async function runSync(step: (t: string) => void): Promise<string> {
  const notes: string[] = []
  let theirs: Snapshot | null = null
  if (IN_CLAUDE) {
    const m: any = await cap('mcp')
    if (!m) throw new Error('Your Google Drive connector is not available in this view.')
    const call = async (tool: string, input: object) => {
      try { return await m.callTool(DRIVE, tool, input) } catch (e: any) {
        if (e?.code === 'selection_required') throw new Error('Choose your shanmugamr021 Google Drive when Claude asks, then press Sync now again.')
        if (e?.code === 'server_not_connected') throw new Error('Google Drive is not connected to Claude.')
        throw new Error(e?.message ?? 'Google Drive did not answer.')
      }
    }
    step('Looking for the GitHub version\'s newest sync file…')
    const found: any = await call('search_files', { query: `title contains 'story-desk-sync' and title contains '${OTHER}' and trashed = false`, orderBy: 'modifiedTime desc', pageSize: 10, excludeContentSnippets: true })
    const files = ((found?.payload?.files ?? found?.files ?? []) as any[]).filter(x => new RegExp(`^story-desk-sync-.*-${OTHER}\\.json\\.gz$`).test(String(x.title)))
    const last = await lastSync()
    const f = files[0]
    if (f && (!last?.note || last.note !== f.id)) {
      step(`Reading ${f.title}…`)
      const got = bytesOf(await call('download_file_content', { fileId: f.id }))
      if (!got) throw new Error('Drive gave the sync file in a form Story Desk could not read.')
      theirs = JSON.parse(await gunzip(got))
      notes.push(`read ${f.title}`)
    } else notes.push('nothing new from the GitHub version')
    step('Reading your stories here…')
    const mine = await snapshot(ME, t => step(`Reading ${t}…`))
    if (theirs) { const r = await mergeIn(theirs, mine, (i, n) => step(`Bringing in changes… ${i} of ${n}`)); notes.push(`${r.added} added, ${r.updated} updated`) }
    step('Saving this version\'s sync file to Drive…')
    const out = theirs ? await snapshot(ME) : mine
    await call('create_file', { title: syncName(ME), base64Content: b64(await gzip(JSON.stringify(out))), contentMimeType: 'application/gzip', disableConversionToGoogleType: true, parentId: SYNC_FOLDER })
    await saveSyncState({ at: Date.now(), from: ME, note: f?.id })
    try {
      const own: any = await call('search_files', { query: `title contains 'story-desk-sync' and title contains '${ME}' and '${SYNC_FOLDER}' in ancestors and trashed = false`, orderBy: 'modifiedTime desc', pageSize: 100, excludeContentSnippets: true })
      const old = toClean(((own?.payload?.files ?? own?.files ?? []) as any[]).filter(x => /^story-desk-sync-.*-claude\.json\.gz$/.test(String(x.title))))
      for (const x of old) await call('trash_file', { fileId: x.id })
      if (old.length) notes.push(`${old.length} old sync file${old.length > 1 ? 's' : ''} moved to Drive's trash`)
    } catch { notes.push('old sync files were not cleaned this time') }
  } else {
    const d = await import('./drive')
    step('Pick the newest sync file from the Claude page, or close the picker to skip…')
    const picked = await d.pickSyncFile()
    if (picked) { theirs = JSON.parse(await gunzip(picked.bytes)); notes.push(`read ${picked.name}`) } else notes.push('no file picked')
    step('Reading your stories here…')
    const mine = await snapshot(ME, t => step(`Reading ${t}…`))
    if (theirs) { const r = await mergeIn(theirs, mine, (i, n) => step(`Bringing in changes… ${i} of ${n}`)); notes.push(`${r.added} added, ${r.updated} updated`) }
    step('Saving this version\'s sync file to Drive…')
    const out = theirs ? await snapshot(ME) : mine
    await d.uploadToDrive(syncName(ME), await gzip(JSON.stringify(out)))
    await saveSyncState({ at: Date.now(), from: ME })
    try {
      const old = toClean((await d.listOwnSyncFiles()).filter(x => /^story-desk-sync-.*-github\.json\.gz$/.test(x.name)))
      for (const x of old) await d.trashOwnFile(x.id)
      if (old.length) notes.push(`${old.length} old sync file${old.length > 1 ? 's' : ''} moved to Drive's trash`)
    } catch { notes.push('old sync files were not cleaned this time') }
  }
  return `Synced: ${notes.join('; ')}.`
}
