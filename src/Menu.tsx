// A small "More" menu: one button that opens a short list of secondary actions, so each block keeps a single primary button.
import { useEffect, useRef } from 'react'

export function Menu({ label = 'More', title, icon = false, children }: { label?: string; title?: string; icon?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const off = (e: MouseEvent) => { const d = ref.current; if (d?.open && !d.contains(e.target as Node)) d.open = false }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && ref.current?.open) ref.current.open = false }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [])
  return (
    <details className="menu" ref={ref}>
      <summary className={icon ? 'menu-dots' : 'btn ghost'} title={title ?? label} aria-label={title ?? label}>{icon ? '⋯' : <>{label} <span aria-hidden className="menu-caret">▾</span></>}</summary>
      <div className="menu-list" role="menu" onClick={e => { if ((e.target as HTMLElement).closest('a,button')) ref.current!.open = false }}>{children}</div>
    </details>
  )
}
