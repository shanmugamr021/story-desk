// Small helpers: dates, downloads, Tamil detection, exports and a line-by-line compare.
import type { Kind, Part, Story } from './data'

export const ONE: Record<Kind, string> = { novel: 'Novel', short: 'Short story', game: 'Game', idea: 'Idea', note: 'Note' }
export const fmtDate = (t: number) => t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const fmtTime = (t: number) => t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
export const isTamil = (s?: string) => !!s && /[\u0B80-\u0BFF]/.test(s)
/** File names can't hold <>:"/\|?* on some systems. */
export const safeName = (s: string) => s.replace(/[<>:"/\\|?*]/g, '-').trim() || 'story'

export function download(name: string, body: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type }))
  a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
/** The story as one document: as plain text, or as a Word file (Word opens this HTML as a .doc). */
export function exportText(s: Story, parts: Part[]) { return [s.title, '', ...parts.flatMap(p => [p.title, '', p.text, ''])].join('\n') }
export function exportWord(s: Story, parts: Part[]) {
  const body = parts.map(p => `<h2>${esc(p.title)}</h2>${p.text.split(/\n{2,}/).map(par => `<p>${esc(par).replace(/\n/g, '<br>')}</p>`).join('')}`).join('<br style="page-break-before:always">')
  return `<html><head><meta charset="utf-8"><title>${esc(s.title)}</title><style>body{font-family:'Noto Serif Tamil','Times New Roman',serif;font-size:12pt;line-height:1.6}h1{font-size:22pt}h2{font-size:16pt;margin-top:24pt}</style></head><body><h1>${esc(s.title)}</h1>${body}</body></html>`
}

export type DiffLine = { t: 'same' | 'add' | 'del'; s: string }
/** Line-by-line differences between two texts (longest common subsequence; long texts are compared by paragraphs). */
export function diff(a: string, b: string): DiffLine[] {
  let x = a.split('\n'), y = b.split('\n')
  if (x.length * y.length > 4_000_000) { x = a.split(/\n{2,}/); y = b.split(/\n{2,}/) }
  if (x.length * y.length > 4_000_000) return [{ t: 'del', s: '(Too long to compare line by line.)' }]
  const n = x.length, m = y.length
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: DiffLine[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ t: 'same', s: x[i] }); i++; j++ }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: 'del', s: x[i++] })
    else out.push({ t: 'add', s: y[j++] })
  }
  while (i < n) out.push({ t: 'del', s: x[i++] })
  while (j < m) out.push({ t: 'add', s: y[j++] })
  return out
}
