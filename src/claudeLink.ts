// Link with the Claude translator page. When Story Desk is opened from that page's
// "Open Story Desk linked to Claude" button, the two pages talk with postMessage:
// Story Desk sends the paragraphs, the page translates them with Claude and sends them back.
// Without that link, Story Desk falls back to copy and paste.

type Row = { id: string; en?: string; ta?: string }
type Waiter = { resolve: (rows: Row[]) => void; reject: (e: Error) => void; onProgress?: (done: number, total: number) => void; ask?: (v: { text?: string; value?: unknown }) => void }

/** The Claude translator page's own frame origin (it carries the page's fixed id), so no other page can pose as it. */
const TRANSLATOR_ORIGIN = 'https://090cdf8e-01f4-4cf1-9817-988f974b2bf0.frame.claudeusercontent.com'
const okOrigin = (o: string) => o === TRANSLATOR_ORIGIN
let link: { win: Window; origin: string } | null = null
const waiters = new Map<string, Waiter>()
const subs = new Set<() => void>()

export const claudeLinked = () => !!link && !link.win.closed
/** This tab was opened by the translator page. Such a tab can't open claude.ai itself (the browser blocks it), so it relies on the link. */
export const openedByTranslator = () => window.name === 'story-desk-linked'
export const onLinkChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

addEventListener('message', e => {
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
  try { window.opener?.postMessage({ format: 'story-desk-hello' }, TRANSLATOR_ORIGIN) } catch { /* no opener */ }
}
helloClaude()

/** Sends paragraphs to the linked translator and resolves with the translations. */
export function translateViaClaude(payload: object, onProgress?: (done: number, total: number) => void): Promise<Row[]> {
  if (!link || link.win.closed) return Promise.reject(new Error('The Claude translator tab is closed. Open Story Desk again from it.'))
  const requestId = Math.random().toString(36).slice(2)
  return new Promise((resolve, reject) => {
    waiters.set(requestId, { resolve, reject, onProgress })
    link!.win.postMessage({ ...payload, requestId }, link!.origin)
  })
}

/** Asks Claude through the linked translator tab. json: the answer is parsed as JSON. careful: the strongest model. */
export function askClaude(prompt: string, opts: { json?: boolean; careful?: boolean } = {}): Promise<{ text?: string; value?: unknown }> {
  if (!link || link.win.closed) return Promise.reject(new Error('Claude is not linked. Open Story Desk from the Claude translator page, and keep that tab open.'))
  const requestId = Math.random().toString(36).slice(2)
  return new Promise((resolve, reject) => {
    waiters.set(requestId, { resolve: () => {}, reject, ask: resolve })
    link!.win.postMessage({ format: 'story-desk-ask', requestId, prompt, json: !!opts.json, careful: !!opts.careful }, link!.origin)
  })
}
