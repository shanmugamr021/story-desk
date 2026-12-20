// A small "More" menu: one button that opens a short list of secondary actions, so each block keeps a single primary button.
// The list is drawn on top of the whole page (not inside the card), so no card or section can cover or clip it,
// and it opens upward or to the left when there is no room below or to the right.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function Menu({ label = 'More', title, icon = false, face, cls, children }: { label?: string; title?: string; icon?: boolean; face?: React.ReactNode; cls?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const place = () => {
    const b = btn.current?.getBoundingClientRect(), l = list.current
    if (!b || !l) return
    const w = l.offsetWidth, h = l.offsetHeight, gap = 6
    let top = b.bottom + gap
    if (top + h > innerHeight - 8 && b.top - gap - h >= 8) top = b.top - gap - h
    top = Math.max(8, Math.min(top, innerHeight - h - 8))
    let left = icon || face ? b.right - w : b.left
    left = Math.max(8, Math.min(left, innerWidth - w - 8))
    setPos({ top, left })
  }
  useLayoutEffect(() => { if (open) place(); else setPos(null) }, [open])
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { const t = e.target as Node; if (!btn.current?.contains(t) && !list.current?.contains(t)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    const move = () => place(), shut = () => setOpen(false)
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    addEventListener('resize', move); addEventListener('scroll', move, true); addEventListener('hashchange', shut)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); removeEventListener('resize', move); removeEventListener('scroll', move, true); removeEventListener('hashchange', shut) }
  }, [open])
  return (
    <span className="menu">
      <button type="button" ref={btn} className={cls ?? (icon ? 'menu-dots' : 'btn')} title={title ?? label} aria-label={title ?? label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {face ?? (icon ? '⋯' : <>{label} <span aria-hidden className="menu-caret">▾</span></>)}
      </button>
      {open && createPortal(
        <div className="menu-list" role="menu" ref={list} style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          onClick={e => { const el = (e.target as HTMLElement).closest('a,button') as HTMLButtonElement | null; if (el && !el.disabled) setOpen(false) }}>{children}</div>,
        document.body)}
    </span>
  )
}
