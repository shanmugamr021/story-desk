// "Move to the shared database": shown in the website when it runs on the shared database.
import { useState } from 'react'
import { copyAndCheck, readFirestore, type MoveReport } from './moveData'

export function MoveDataPage() {
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const [backedUp, setBackedUp] = useState(false)
  const [report, setReport] = useState<MoveReport | null>(null)
  const run = async () => {
    setErr(''); setReport(null)
    try {
      const docs = await readFirestore(setStep)
      // 1. Backup first, on this device, before anything is written.
      setStep('Saving the backup file')
      const blob = new Blob([JSON.stringify({ format: 'story-desk-firestore-backup-1', exportedAt: Date.now(), docs })], { type: 'application/json' })
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `story-desk-firebase-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      setBackedUp(true)
      // 2 and 3. Copy, then check every document.
      setReport(await copyAndCheck(docs, setStep))
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setStep('')
  }
  const ok = report && !report.missing.length && !report.different.length
  return (
    <div className="wrap tool-page">
      <nav className="crumbs"><a href="#/">Home</a> <span>›</span> <span>Move to the shared database</span></nav>
      <h1 className="ptitle2">Move to the shared database</h1>
      <p className="small">This copies everything from Firebase into the database Story Desk and the video studio share. First it saves a full backup file to this device. Nothing is deleted in Firebase; you can run it again safely, and documents already moved are left as they are.</p>
      {!import.meta.env.VITE_STORY_API && <p className="error">This website is not set up for the shared database yet.</p>}
      <button className="btn primary" disabled={!!step || !import.meta.env.VITE_STORY_API} onClick={() => void run()}>{report ? 'Run again' : 'Back up, copy and check'}</button>
      {step && <p className="note slim" role="status">{step}…</p>}
      {backedUp && <p className="small muted">The backup file was saved to this device's downloads.</p>}
      {err && <p className="error">{err}</p>}
      {report && (
        <div className={`note ${ok ? '' : 'error'}`} role="status">
          <p><strong>{ok ? 'Everything is in the shared database.' : 'Some documents did not match.'}</strong> {report.matched} of {report.total} documents checked and matching ({report.written} copied now, {report.alreadyThere} already there).</p>
          <ul className="small">{Object.entries(report.byCollection).map(([k, n]) => <li key={k}>{k}: {n}</li>)}</ul>
          {report.missing.length > 0 && <p className="small">Missing: {report.missing.slice(0, 20).join(', ')}{report.missing.length > 20 ? '…' : ''}</p>}
          {report.different.length > 0 && <p className="small">Different (the database already had another version; nothing was overwritten): {report.different.slice(0, 20).join(', ')}{report.different.length > 20 ? '…' : ''}</p>}
        </div>
      )}
    </div>
  )
}
