// Takes your stories from the GitHub version of Story Desk when it sends them here, once, into an empty Story Desk.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react'
import { IN_CLAUDE } from './runtime'

const FROM = 'https://shanmugamr021.github.io'
export function ClaudeImport() {
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!IN_CLAUDE) return
    let busy = false
    const on = async (e: MessageEvent) => {
      const d = e.data || {}
      if (e.origin !== FROM || d.format !== 'story-desk-move' || typeof d.json !== 'string' || busy) return
      const src = e.source as Window | null
      const tell = (m: object) => { try { src?.postMessage({ format: 'story-desk-move-status', ...m }, FROM) } catch { /* closed */ } }
      busy = true
      try {
        const m = await import('./migrate')
        const o = JSON.parse(d.json)
        const want = m.counts(o)
        tell({ state: 'received', want })
        const { getDocs, collection, getFirestore } = await import('./firestore')
        const have = (await getDocs(collection(getFirestore(), 'stories'))).size
        if (have && !d.force) { tell({ state: 'not-empty', have }); setNote(''); return }
        setNote('Moving your stories in…')
        await m.importFull(o, (i, n) => { setNote(`Moving your stories in… ${i} of ${n}`); if (i % 10 === 0) tell({ state: 'progress', i, n }) })
        setNote('Checking the move…')
        const got = m.counts(await m.fullExport())
        const same = Object.keys(want).every(k => want[k] === got[k])
        tell({ state: 'done', want, got, same })
        setNote(same ? 'Your stories are here. Reload to see them.' : 'Most of your stories moved, but some counts differ. Ask Claude to check.')
      } catch (err: any) { tell({ state: 'error', error: String(err?.message ?? err?.code ?? err) }); setNote(`The move stopped: ${err?.message ?? err}`) }
      finally { busy = false }
    }
    addEventListener('message', on)
    return () => removeEventListener('message', on)
  }, [])
  return note ? <p className="note slim innote">{note} {/Reload/.test(note) && <button className="link" onClick={() => location.reload()}>Reload</button>}</p> : null
}
