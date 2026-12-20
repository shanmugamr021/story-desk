// Phone drawers: a panel that slides in from the left over a dimmed page. It closes on a tap outside,
// a swipe to the left, Esc, or when you pick a page.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/** Esc, swipe left and page changes close an open drawer; the page behind it doesn't scroll while it is open. */
export function useDrawerClose(open: boolean, close: () => void, panel: React.RefObject<HTMLElement | null>) {
  const shut = useRef(close); shut.current = close
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') shut.current() }
    const nav = () => shut.current()
    let x0 = 0, y0 = 0
    const start = (e: TouchEvent) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY }
    const end = (e: TouchEvent) => { const t = e.changedTouches[0]; if (x0 - t.clientX > 60 && Math.abs(t.clientY - y0) < 50) shut.current() }
    const p = panel.current
    document.addEventListener('keydown', esc); addEventListener('hashchange', nav)
    p?.addEventListener('touchstart', start, { passive: true }); p?.addEventListener('touchend', end)
    const before = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', esc); removeEventListener('hashchange', nav)
      p?.removeEventListener('touchstart', start); p?.removeEventListener('touchend', end)
      document.body.style.overflow = before
    }
  }, [open])
}

export function Drawer({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useDrawerClose(open, onClose, panel)
  useEffect(() => { if (open) panel.current?.focus() }, [open])
  return createPortal(
    <div className={`drawer-back${open ? ' open' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} aria-hidden={!open}>
      <div className="drawer" ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        onClick={e => { if ((e.target as HTMLElement).closest('a[href]')) onClose() }}>{children}</div>
    </div>, document.body)
}
