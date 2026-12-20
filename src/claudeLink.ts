// Link with the Claude translator page. When Story Desk is opened from that page's
// "Open Story Desk linked to Claude" button, the two pages talk with postMessage:
// Story Desk sends the paragraphs, the page translates them with Claude and sends them back.
// Without that link, Story Desk falls back to copy and paste.

import { IN_CLAUDE, cap } from './claude/runtime'

type Row = { id: string; en?: string; ta?: string }
type Waiter = { resolve: (rows: Row[]) => void; reject: (e: Error) => void; onProgress?: (done: number, total: number) => void; ask?: (v: { text?: string; value?: unknown }) => void }

/** The Claude translator page's own frame origin (it carries the page's fixed id), so no other page can pose as it. */
const TRANSLATOR_ORIGIN = 'https://090cdf8e-01f4-4cf1-9817-988f974b2bf0.frame.claudeusercontent.com'
const okOrigin = (o: string) => o === TRANSLATOR_ORIGIN
let link: { win: Window; origin: string } | null = null
const waiters = new Map<string, Waiter>()
const subs = new Set<() => void>()

/* eslint-disable @typescript-eslint/no-explicit-any */
// Inside the Claude page, Claude is built in: no translator tab, no link.
let sampleFn: any = null
export const claudeLinked = () => IN_CLAUDE ? !!sampleFn : (!!link && !link.win.closed)
/** This tab was opened by the translator page. Such a tab can't open claude.ai itself (the browser blocks it), so it relies on the link. */
export const openedByTranslator = () => IN_CLAUDE || window.name === 'story-desk-linked'
export const onLinkChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
if (IN_CLAUDE) cap('sample').then(s => { sampleFn = s; subs.forEach(f => f()) })

addEventListener('message', e => {
  if (IN_CLAUDE) return
  const d = e.data || {}
  if (!okOrigin(e.origin) || !e.source) return
  if (d.format === 'claude-translator-ready') {
    link = { win: e.source as Window, origin: e.origin }
    try { (e.source as Window).postMessage({ format: 'story-desk-ack' }, e.origin) } catch { /* closed */ }
    subs.forEach(f => f())
    return
  }
  if (d.format === 'story-desk-context' || d.format === 'story-desk-proposals') {
    const src = e.source as Window, origin = e.origin
    const reply = (m: object) => { try { src.postMessage({ ...m, requestId: d.requestId }, origin) } catch { /* closed */ } }
    if (!link || link.win.closed) { link = { win: src, origin }; subs.forEach(f => f()) }
    import('./chatBridge').then(async b => {
      try {
        if (d.format === 'story-desk-context') reply({ format: 'story-desk-context-data', ...(await b.contextFor(typeof d.storyId === 'string' ? d.storyId : undefined)) })
        else reply({ format: 'story-desk-proposals-ok', count: await b.deliver(d, 'tab') })
      } catch (err) { reply({ format: d.format === 'story-desk-context' ? 'story-desk-context-data' : 'story-desk-proposals-ok', error: String((err as Error)?.message ?? err) }) }
    })
    return
  }
  const w = typeof d.requestId === 'string' ? waiters.get(d.requestId) : undefined
  if (!w) return
  if (d.format === 'story-desk-progress') w.onProgress?.(Number(d.done) || 0, Number(d.total) || 0)
  if (d.format === 'story-desk-answer') {
    waiters.delete(d.requestId)
    if (d.error) w.reject(new Error(String(d.error)))
    else w.ask?.({ text: typeof d.text === 'string' ? d.text : undefined, value: d.value })
    return
  }
  if (d.format === 'story-desk-translated') {
    waiters.delete(d.requestId)
    if (d.error) w.reject(new Error(String(d.error)))
    else w.resolve(Array.isArray(d.rows) ? d.rows.filter((r: Row) => r && typeof r.id === 'string') : [])
  }
})

/** Says hello to the page that opened Story Desk; it answers only if it is the Claude translator. Carries no story text. */
export function helloClaude() {
  if (IN_CLAUDE) return
  try { window.opener?.postMessage({ format: 'story-desk-hello' }, TRANSLATOR_ORIGIN) } catch { /* no opener */ }
}
helloClaude()

/** Sends paragraphs to the linked translator and resolves with the translations. */
export function translateViaClaude(payload: object, onProgress?: (done: number, total: number) => void): Promise<Row[]> {
  if (IN_CLAUDE) return translateHere(payload as any, onProgress)
  if (!link || link.win.closed) return Promise.reject(new Error('The Claude translator tab is closed. Open Story Desk again from it.'))
  const requestId = Math.random().toString(36).slice(2)
  return new Promise((resolve, reject) => {
    waiters.set(requestId, { resolve, reject, onProgress })
    link!.win.postMessage({ ...payload, requestId }, link!.origin)
  })
}

/** Asks Claude through the linked translator tab. json: the answer is parsed as JSON. careful: the strongest model. */
export function askClaude(prompt: string, opts: { json?: boolean; careful?: boolean } = {}): Promise<{ text?: string; value?: unknown }> {
  if (IN_CLAUDE) return askHere(prompt, opts)
  if (!link || link.win.closed) return Promise.reject(new Error('Claude is not linked. Open Story Desk from the Claude translator page, and keep that tab open.'))
  const requestId = Math.random().toString(36).slice(2)
  return new Promise((resolve, reject) => {
    waiters.set(requestId, { resolve: () => {}, reject, ask: resolve })
    link!.win.postMessage({ format: 'story-desk-ask', requestId, prompt, json: !!opts.json, careful: !!opts.careful }, link!.origin)
  })
}

// ---------- Claude built into the page ----------
const errText = (e: any) => {
  const c = e?.code
  if (c === 'not_granted' || c === 'sampling_disabled') return 'Claude was not allowed for this page. Allow it when Claude asks, then try again.'
  if (c === 'rate_limited') return 'Claude is busy or your usage limit is reached. Try again a little later.'
  if (c === 'invalid_json') return 'Claude\'s answer could not be read. Try again.'
  if (c === 'prompt_too_large') return 'That is too much for Claude at once. Try a smaller part.'
  return String(e?.message ?? e ?? 'Claude did not answer. Try again.')
}
async function ready() {
  const s = sampleFn ?? await cap('sample')
  if (!s) throw new Error('Claude is not available in this view. Open Story Desk in Claude.')
  sampleFn = s; return s
}
async function askHere(prompt: string, opts: { json?: boolean; careful?: boolean }) {
  const s = await ready()
  const o = { modelTier: opts.careful ? 'complex' : 'default', cache: false }
  try {
    const p = prompt.slice(0, 240000)
    return opts.json ? { value: await s.json(p, o) } : { text: (await s(p, o)).text as string }
  } catch (e) { throw new Error(errText(e)) }
}
export const TRANSLATE_RULES = `You translate a Tamil novelist's own manuscript between English and Tamil.
- Translate each line into the other language. Keep the meaning, tone, mood and the speaker's voice.
- Do not add, drop, explain or summarise anything. Keep line breaks inside a line.
- Write natural literary Tamil, the way a good Tamil novelist writes, not word for word. Dialogue reads as natural spoken Tamil when the English is casual.
- Keep names as names. In Tamil script: Shanmathi is ஷண்மதி, Thanjai Prakash is தஞ்சை ப்ரகாஷ்.
- When going from Tamil to English, write clear, warm literary English.`
type InRow = { id: string; type?: string; from: 'en' | 'ta'; text: string }
async function translateHere(m: { story?: string; chapter?: string; scene?: string; rows: InRow[]; careful?: boolean }, onProgress?: (done: number, total: number) => void): Promise<Row[]> {
  const s = await ready()
  const rows = (m.rows ?? []).filter(r => r && r.id && String(r.text || '').trim())
  const batches: InRow[][] = []; let cur: InRow[] = [], size = 0
  for (const r of rows) { const n = String(r.text).length; if (cur.length && (cur.length >= 20 || size + n > 7000)) { batches.push(cur); cur = []; size = 0 } cur.push(r); size += n }
  if (cur.length) batches.push(cur)
  const done: Row[] = []
  for (const b of batches) {
    onProgress?.(done.length, rows.length)
    const lines = b.map(r => ({ id: String(r.id), kind: r.type || 'narration', from: r.from === 'ta' ? 'Tamil' : 'English', text: String(r.text) }))
    let res: any
    try {
      res = await s.json(`${TRANSLATE_RULES}\n\nStory: ${m.story || ''}\nChapter: ${m.chapter || ''}\nScene: ${m.scene || ''}\n\nLines to translate (JSON):\n${JSON.stringify(lines)}\n\nReply with only a JSON array with one object per line, same ids and order: [{"id":"…","text":"<translation>"}]`, { modelTier: m.careful ? 'complex' : 'default' })
    } catch (e) { if (done.length) break; throw new Error(errText(e)) }
    const got = new Map((Array.isArray(res) ? res : []).filter((x: any) => x && x.id != null).map((x: any) => [String(x.id), String(x.text || '').trim()]))
    for (const r of b) { const t = got.get(String(r.id)); if (t) done.push(r.from === 'ta' ? { id: r.id, en: t } : { id: r.id, ta: t }) }
  }
  onProgress?.(done.length, rows.length)
  return done
}
