// "Last synced" and Sync now, in the top bar of both versions.
import { useEffect, useState } from 'react'
import { lastSync } from './sync'
import { runSync } from './syncRun'

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
export function SyncButton() {
  const [at, setAt] = useState<number | null>(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { lastSync().then(s => setAt(s?.at ?? null)) }, [])
  const go = async () => {
    setNote(''); setBusy('Starting…')
    try { const r = await runSync(setBusy); setNote(r); setAt(Date.now()) } catch (e) { setNote(String((e as Error)?.message ?? e)) } finally { setBusy('') }
  }
  return (
    <span className="syncbtn">
      <button className="btn ghost sm" disabled={!!busy} onClick={go} title={note || 'Keeps the GitHub version and the Claude page in step through your Google Drive'}>{busy ? 'Syncing…' : 'Sync now'}</button>
      <span className="tiny muted">{busy || note || (at ? `Synced ${ago(at)}` : 'Not synced yet')}</span>
    </span>
  )
}
