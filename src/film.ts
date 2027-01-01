// "Film file": one chapter as JSON for the video side (the Film planner page, then the video studio).
// Only what a film plan needs goes in: the chapter's scenes in both languages and the story's characters.
import type { Scene } from './scenes'

export interface FilmCharacter { name: string; role?: string; look?: string; traits?: string }
export interface FilmFile {
  format: 'story-desk-film-1'
  story: { id: string; title: string }
  chapter: { id: string; title: string }
  language: 'en' | 'ta' | 'both'
  scenes: { title: string; text: string }[]
  characters: FilmCharacter[]
  exportedAt: string
}

const rowText = (r: { en: string; ta: string }, l: 'en' | 'ta' | 'both') =>
  (l === 'en' ? [r.en || r.ta] : l === 'ta' ? [r.ta || r.en] : [r.en, r.ta]).map(t => t?.trim()).filter(Boolean).join('\n')

export function filmFile(
  story: { id: string; title: string },
  chapter: { id: string; title: string },
  scenes: Scene[],
  characters: (FilmCharacter & { storyIds: string[] })[],
  language: 'en' | 'ta' | 'both',
): FilmFile {
  return {
    format: 'story-desk-film-1',
    story: { id: story.id, title: story.title },
    chapter: { id: chapter.id, title: chapter.title },
    language,
    scenes: scenes
      .map(s => ({ title: s.title, text: s.rows.map(r => rowText(r, language)).filter(Boolean).join('\n\n') }))
      .filter(s => s.text),
    characters: characters
      .filter(c => c.storyIds.includes(story.id))
      .map(({ name, role, look, traits }) => Object.fromEntries(Object.entries({ name, role, look, traits }).filter(([, v]) => v)) as unknown as FilmCharacter),
    exportedAt: new Date().toISOString(),
  }
}

// "Send to video studio": posts the same Film file to the studio's /import/story-desk. The studio address and its
// send key are kept on this device only (never in Firestore). Sending the same chapter again updates it there.
const URL_KEY = 'sd-studio-url', SECRET_KEY = 'sd-studio-key'
export function studioSettings(): { url: string; key: string } {
  try { return { url: localStorage.getItem(URL_KEY) ?? '', key: localStorage.getItem(SECRET_KEY) ?? '' } } catch { return { url: '', key: '' } }
}
export function saveStudioSettings(url: string, key: string) {
  localStorage.setItem(URL_KEY, url.trim().replace(/\/$/, '')); localStorage.setItem(SECRET_KEY, key.trim())
}
export interface SendResult { projectId: string; newProject: boolean; newChapter: boolean; scenes: { added: number; updated: number; unchanged: number; keptExtra: number }; charactersAdded: string[] }
/** Sends with the send key if one is saved here, otherwise with your Google sign-in (the studio allows your account). */
export async function sendToStudio(file: FilmFile, fetchImpl: typeof fetch = fetch, signInToken?: () => Promise<string | null>): Promise<SendResult> {
  const { url } = studioSettings()
  let { key } = studioSettings()
  if (!url) throw new Error('Set the video studio address first.')
  if (!key && signInToken) key = (await signInToken()) ?? ''
  if (!key) throw new Error('Sign in to Story Desk with Google, or save a send key for the video studio.')
  let res: Response
  try {
    res = await fetchImpl(`${url}/import/story-desk`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(file) })
  } catch { throw new Error('Could not reach the video studio. Is it running at that address?') }
  const data = await res.json().catch(() => ({})) as SendResult & { error?: string }
  if (!res.ok) throw new Error(data.error ?? `The video studio answered ${res.status}.`)
  return data
}
export function describeSend(r: SendResult): string {
  const s = r.scenes, parts = [s.added && `${s.added} new`, s.updated && `${s.updated} updated`, s.unchanged && `${s.unchanged} unchanged`].filter(Boolean).join(', ')
  return `${r.newProject ? 'New video project made' : r.newChapter ? 'Chapter added to its video project' : 'Chapter updated in the video studio'}: scenes ${parts || 'none'}.${r.charactersAdded.length ? ` Added ${r.charactersAdded.join(', ')}.` : ''}`
}
