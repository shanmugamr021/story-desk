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
    try { const r = await runSync(setBusy); setNote(r); setAt(Date.now()) } catch (e) { setNote(String((e as Error)?.message ?? e)) } finally { setBusy(''); setTimeout(() => setNote(''), 10000) }
  }
  const status = busy || note || (at ? `Synced ${ago(at)}` : 'Not synced yet')
  return (
    <span className="syncbtn">
      <button className={`btn ghost sm syncicon${busy ? ' spin' : ''}`} disabled={!!busy} onClick={go} aria-label={`Sync now. ${status}`}
        title={`Sync now: keeps the GitHub version and the Claude page in step through your Google Drive.\n${status}`}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a9 9 0 0 1-15.5 6.2M3 12A9 9 0 0 1 18.5 5.8" /><path d="M21 4v5h-5M3 20v-5h5" /></svg>
        <span className="synclabel">{busy ? 'Syncing' : 'Sync'}</span>
        <i className={`syncdot ${at ? (Date.now() - at < 86400000 ? 'ok' : 'old') : 'never'}`} aria-hidden />
      </button>
      {(busy || note) && <span className="tiny muted syncnote">{busy || note}</span>}
    </span>
  )
}
