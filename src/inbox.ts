// Chapters that arrive from other Claude chats (such as the roleplay in Story writing) through the Drive inbox.
// Each file waits here until you accept it into a story or skip it. Accepting keeps the chapter's old text as a version.
import { collection, doc, getDocs, setDoc } from 'firebase/firestore'
import { addPart, getDb, listParts, logChange, savePart, type Part, type Story } from './data'
import { emptyScene, isTamilPara, rid, textToRows, textToScenes, type Row, type Scene } from './scenes'
import { saveIssue, ISSUE_KINDS } from './studio'

export const INBOX_FORMAT = 'story-desk-inbox-1'
export type InboxAction = 'add_scenes' | 'replace_chapter' | 'new_chapter'
export interface InboxPayload {
  story?: string; chapter?: string; chapter_number?: number; action?: InboxAction
  scenes?: { title?: string; paragraphs?: (string | { en?: string; ta?: string })[]; text?: string }[]
  text?: string; summary?: string; source?: string; issues?: { title: string; detail?: string; kind?: string }[]
}
export interface InboxItem { id: string; name: string; at: number; state: 'pending' | 'accepted' | 'skipped'; raw: string; error?: string; doneNote?: string; doneAt?: number }

const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const box = () => collection(D(), 'inbox')

export async function listInbox(): Promise<InboxItem[]> {
  const s = await getDocs(box())
  return s.docs.map(d => ({ ...(d.data() as Omit<InboxItem, 'id'>), id: d.id })).sort((a, b) => b.at - a.at)
}

/** Reads a file: JSON in the inbox format, or plain text with "Story:" and "Chapter:" lines at the top. */
export function parseInbox(raw: string): { p?: InboxPayload; error?: string } {
  const t = raw.replace(/^\uFEFF/, '').trim()
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t)
      if (j.format && j.format !== INBOX_FORMAT) return { error: `Unknown format "${j.format}".` }
      if (!j.scenes?.length && !j.text?.trim()) return { error: 'The file has no scenes or text.' }
      return { p: j }
    } catch (e) { return { error: `The JSON could not be read: ${(e as Error).message}` } }
  }
  const head: Record<string, string> = {}
  const lines = t.split('\n'); let i = 0
  for (; i < lines.length; i++) { const m = lines[i].match(/^(story|chapter|action|source|summary)\s*:\s*(.+)$/i); if (!m) break; head[m[1].toLowerCase()] = m[2].trim() }
  const text = lines.slice(i).join('\n').trim()
  if (!text) return { error: 'The file has no text.' }
  return { p: { story: head.story, chapter: head.chapter, action: head.action as InboxAction, source: head.source, summary: head.summary, text } }
}

export async function addToInbox(files: { id: string; name: string; text: string }[]): Promise<{ added: number; known: number }> {
  const have = new Set((await listInbox()).map(x => x.id)); let added = 0
  for (const f of files) {
    if (have.has(f.id) || /^readme\b/i.test(f.name)) continue
    const { error } = parseInbox(f.text)
    await setDoc(doc(box(), f.id), { name: f.name, at: Date.now(), state: 'pending', raw: f.text.slice(0, 900000), ...(error ? { error } : {}) }); added++
  }
  return { added, known: files.length - added }
}

export async function skipInbox(it: InboxItem) { await setDoc(doc(box(), it.id), { state: 'skipped', doneAt: Date.now() }, { merge: true }) }

const norm = (s = '') => s.toLowerCase().normalize('NFKC').replace(/^(chapter|அத்தியாயம்)\s*\d+\s*[:.\-–]\s*/i, '').replace(/\s+/g, ' ').trim()
export const matchStory = (p: InboxPayload, list: Story[]) => list.find(s => s.id === p.story) ?? list.find(s => norm(s.title) === norm(p.story)) ?? list.find(s => p.story && norm(s.title).includes(norm(p.story)))
export function matchChapter(p: InboxPayload, parts: Part[]) {
  const ch = parts.filter(q => q.kind === 'chapter' && !q.archived).sort((a, b) => a.order - b.order)
  return ch.find(q => q.id === p.chapter) ?? ch.find(q => norm(q.title) === norm(p.chapter)) ?? (p.chapter_number ? ch[p.chapter_number - 1] : undefined)
}

export function payloadScenes(p: InboxPayload, title: string): Scene[] {
  if (p.scenes?.length) return p.scenes.map((s, i) => {
    const rows: Row[] = s.paragraphs?.length
      ? s.paragraphs.map(x => typeof x === 'string' ? (isTamilPara(x) ? { id: rid(), type: 'narration' as const, en: '', ta: x.trim() } : { id: rid(), type: 'narration' as const, en: x.trim(), ta: '' }) : { id: rid(), type: 'narration' as const, en: (x.en ?? '').trim(), ta: (x.ta ?? '').trim() }).filter(r => r.en || r.ta)
      : textToRows(s.text ?? '')
    return { id: rid(), title: s.title?.trim() || `Scene ${i + 1}`, rows: rows.length ? rows : emptyScene().rows }
  })
  return textToScenes(p.text ?? '', title)
}

/** Files the chapter into the story. Returns a one-line note of what was done. */
export async function acceptInbox(it: InboxItem, story: Story, chapterId: string, action: InboxAction): Promise<string> {
  const { p } = parseInbox(it.raw); if (!p) throw new Error('This file could not be read.')
  const parts = await listParts(story.id)
  const q = parts.find(x => x.id === chapterId)
  const src = p.source?.trim() || 'Story writing roleplay'
  const title = p.chapter?.trim() || q?.title || it.name.replace(/\.[^.]+$/, '')
  const scenes = payloadScenes(p, title)
  let done: string
  if (!q || action === 'new_chapter') {
    const order = parts.reduce((m, x) => Math.max(m, x.order), -1) + 1
    await addPart(story.id, title, 'chapter', order, scenes, p.summary)
    await logChange(story.id, `Brought in from ${src}: new chapter ${title}`)
    done = `New chapter "${title}" in ${story.title}`
  } else {
    const old = q.scenes?.length ? q.scenes : textToScenes(q.text, q.title)
    const blank = old.length === 1 && old[0].rows.every(r => !r.en.trim() && !r.ta.trim())
    const next = action === 'replace_chapter' || blank ? scenes : [...old, ...scenes]
    await savePart(story.id, { ...q, scenes: next, summary: q.summary || p.summary }, { ...q, scenes: old }, `${action === 'replace_chapter' ? 'Replaced' : 'Added scenes'} from ${src}`)
    done = `${action === 'replace_chapter' ? 'Replaced' : `Added ${scenes.length} scene${scenes.length === 1 ? '' : 's'} to`} "${q.title}" in ${story.title}`
  }
  for (const x of p.issues ?? []) if (x?.title) await saveIssue(story.id, { title: String(x.title).trim(), detail: x.detail, kind: x.kind && ISSUE_KINDS.includes(x.kind) ? x.kind : 'other', status: 'open', at: Date.now() }, `Issue from ${src}: ${x.title}`)
  await setDoc(doc(box(), it.id), { state: 'accepted', doneAt: Date.now(), doneNote: done }, { merge: true })
  return done
}
