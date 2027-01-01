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
