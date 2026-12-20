// The Claude chat page (the translator page in Claude, which also runs in the Claude phone app) talks to Story Desk:
// it asks a linked tab for a story's context, and sends back Claude's answer with its proposed changes.
// Changes never apply by themselves: they arrive in the story's Story Assistant as cards to Apply or Skip.
import { addChat, type Proposal } from './studio'
import { listParts, listStories } from './data'
import { buildContext } from './storyContext'
import { FORMAT, MODE_RULES, ROLE } from './Assistant'

export const IN_FORMAT = 'story-desk-proposals'
export interface Incoming { storyId: string; question?: string; reply?: string; proposals?: unknown; mode?: string }

/** Context for the chat page: the story list, and for one story what the Story Assistant's Ask mode sees. */
export async function contextFor(storyId?: string) {
  const stories = (await listStories()).map(s => ({ id: s.id, title: s.title, status: s.status }))
  let context = ''
  if (storyId && stories.some(s => s.id === storyId)) {
    const s = (await listStories()).find(x => x.id === storyId)!
    context = await buildContext(s, await listParts(storyId), 'ask')
  }
  return { stories, storyId, context, prompts: { role: ROLE, rules: MODE_RULES, format: FORMAT } }
}

/** Puts the chat page's answer into the story's Story Assistant, then opens it there. */
export async function deliver(x: Incoming, via: 'tab' | 'link'): Promise<number> {
  const stories = await listStories()
  if (!stories.some(s => s.id === x.storyId)) throw new Error('That story is not in Story Desk.')
  const proposals = (Array.isArray(x.proposals) ? x.proposals : []).filter(p => p && typeof p === 'object' && typeof (p as { type?: unknown }).type === 'string').slice(0, 12) as Proposal[]
  const at = Date.now()
  if (x.question) await addChat(x.storyId, { role: 'user', text: String(x.question).slice(0, 8000), at, mode: x.mode })
  await addChat(x.storyId, { role: 'assistant', text: `${String(x.reply ?? '').slice(0, 20000)}\n\n(From your Claude chat${via === 'link' ? ', by link' : ''}.)`.trim(), at: at + 1, mode: x.mode, proposals })
  location.hash = `#/s/${encodeURIComponent(x.storyId)}`
  setTimeout(() => { dispatchEvent(new Event('sd-chat-reload')); dispatchEvent(new Event('sd-open-ai')) }, 300)
  return proposals.length
}

/** A Story Desk link with ?in=… carries a chat answer (compressed). Read it once, then take it off the address. */
export async function takeLinkIn(): Promise<Incoming | null> {
  const u = new URL(location.href); const data = u.searchParams.get('in')
  if (!data) return null
  u.searchParams.delete('in'); history.replaceState(null, '', u.pathname + u.search + u.hash)
  try {
    const b64 = data.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const txt = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    const j = JSON.parse(txt)
    return j?.format === IN_FORMAT && typeof j.storyId === 'string' ? j : null
  } catch { return null }
}
