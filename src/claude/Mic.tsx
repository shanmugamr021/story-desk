// Speak instead of typing, with Claude's dictation. Shown only where Claude offers it.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react'
import { cap } from './runtime'

export function Mic({ onText }: { onText: (t: string) => void }) {
  const [d, setD] = useState<any>(null)
  const [on, setOn] = useState(false)
  const [off, setOff] = useState(false)
  const cb = useRef(onText); cb.current = onText
  useEffect(() => {
    let live = true
    cap('dictation').then(x => {
      if (!live || !x) return
      setD(x)
      x.onFinal?.(({ text }: { text: string }) => text && cb.current(text))
      x.onState?.(({ state }: { state: string }) => setOn(state === 'listening'))
    })
    return () => { live = false }
  }, [])
  if (!d || off) return null
  const click = () => {
    if (on) { d.stop().catch(() => {}); return }
    d.start().catch((e: any) => { if (e?.code === 'not_granted') setOff(true) })
  }
  return <button type="button" className={`btn sm ${on ? 'primary' : 'ghost'}`} title={on ? 'Stop dictation' : 'Speak instead of typing'} aria-pressed={on} onClick={click}>{on ? '■ Stop' : '🎙 Speak'}</button>
}
