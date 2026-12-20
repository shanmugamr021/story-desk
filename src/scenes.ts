// Chapters hold scenes; a scene is a list of rows, each an English paragraph beside its Tamil paragraph.
export type RowType = 'narration' | 'dialogue' | 'action' | 'description'
export const ROW_TYPES: RowType[] = ['narration', 'dialogue', 'action', 'description']
export interface Row { id: string; type: RowType; en: string; ta: string }
export interface Scene { id: string; title: string; rows: Row[] }

export const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const TAMIL = /[\u0B80-\u0BFF]/g
/** A paragraph is Tamil when Tamil letters outnumber Latin ones. */
export const isTamilPara = (s: string) => (s.match(TAMIL)?.length ?? 0) > (s.match(/[A-Za-z]/g)?.length ?? 0)
const countWords = (t: string) => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length
export const rowWords = (r: Row) => countWords(r.en) || countWords(r.ta)
export const sceneWords = (s: Scene) => s.rows.reduce((a, r) => a + rowWords(r), 0)
export const scenesWords = (l: Scene[]) => l.reduce((a, s) => a + sceneWords(s), 0)
export const emptyRow = (type: RowType = 'narration'): Row => ({ id: rid(), type, en: '', ta: '' })
export const emptyScene = (title = 'New scene'): Scene => ({ id: rid(), title, rows: [emptyRow()] })

const guessType = (p: string): RowType => /^["“'‘]|^[-–—]\s|^\*?\*?[A-Z][\w .]{0,20}:\s/.test(p) ? 'dialogue' : 'narration'

/** Splits text into paragraphs on blank lines; each becomes a row in the English or Tamil column. */
/** Joins hard line wraps inside a paragraph (lines broken mid-sentence by the old file), keeping real line breaks like verse or a list. */
export function unwrap(p: string): string {
  if (typeof p !== 'string' || !p.includes('\n')) return p
  const lines = p.split('\n')
  let out = lines[0]
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1].trimEnd(), next = lines[i].trimStart()
    const join = next && prev && (/^[a-z]/.test(next) || (prev.length >= 55 && !/[.!?"”’:;…)\]—-]$/.test(prev)))
    out = join ? out.trimEnd() + ' ' + next : out + '\n' + lines[i]
  }
  return out
}

export function textToRows(text: string): Row[] {
  const paras = stripFrontMatter(text.replace(/\r/g, '')).split(/\n\s*\n/).map(p => unwrap(p.trim())).filter(p => p && !/^-{3,}$|^\*{3,}$/.test(p))
  const rows = paras.map(p => isTamilPara(p) ? { id: rid(), type: guessType(p), en: '', ta: p } : { id: rid(), type: guessType(p), en: p, ta: '' })
  return rows.length ? rows : [emptyRow()]
}

/** Splits a chapter into scenes at "## Scene ..." style headings; text before the first heading is its own scene. */
export function textToScenes(text: string, chapterTitle: string): Scene[] {
  const body = text.replace(/\r/g, '').replace(/^#\s+.*\n/, '')
  const parts = body.split(/^##\s+(.+)$/m)
  const out: Scene[] = []
  if (parts[0].trim()) out.push({ id: rid(), title: parts.length > 1 ? 'Opening' : chapterTitle, rows: textToRows(parts[0]) })
  for (let i = 1; i < parts.length; i += 2) out.push({ id: rid(), title: parts[i].replace(/^Scene\s+\d+\s*[:.\-–]\s*/i, '').trim() || `Scene ${out.length + 1}`, rows: textToRows(parts[i + 1] ?? '') })
  return out.length ? out : [emptyScene(chapterTitle)]
}

/** Lays an English text and its Tamil version side by side, paragraph by paragraph. */
export function pairTexts(en: string, ta: string): Row[] {
  const e = textToRows(en).filter(r => r.en), t = textToRows(ta).filter(r => r.ta)
  return Array.from({ length: Math.max(e.length, t.length) }, (_, i) => ({ id: rid(), type: e[i]?.type ?? t[i]?.type ?? 'narration', en: e[i]?.en ?? '', ta: t[i]?.ta ?? '' }))
}

/** Plain text of scenes, for export, compare and search. lang picks the column; 'both' keeps each pair together. */
export function scenesText(l: Scene[], lang: 'en' | 'ta' | 'both' = 'both'): string {
  return l.map(s => [`## ${s.title}`, ...s.rows.map(r => lang === 'en' ? r.en || r.ta : lang === 'ta' ? r.ta || r.en : [r.en, r.ta].filter(Boolean).join('\n\n')).filter(Boolean)].join('\n\n')).join('\n\n')
}

/** Removes a file's header block (--- title: ... ---) so it doesn't show up as story text. */
export function stripFrontMatter(t: string): string { return t.replace(/^\s*---\s*\n[\s\S]*?\n---\s*\n/, '') }
