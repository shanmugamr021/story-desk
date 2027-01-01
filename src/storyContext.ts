// What Claude is told about a story: plan, chapters, issues, characters, and for Ask mode the whole text.
// Used by the Story Assistant here and by the Claude chat page through the link.
import type { Part, Story } from './data'
import { scenesOf } from './Chapter'
import { scenesText } from './scenes'
import { getCheck, getPlan, listCharacters, listIssues } from './studio'
import { listWorlds } from './worlds'
import { CHARACTER_SECTIONS, WORLD_SECTIONS, sectionText } from './bible'
import type { Mode } from './Assistant'

const cut = (s: string, n: number) => s.length > n ? s.slice(0, n) + ' …[cut]' : s

export async function buildContext(story: Story, parts: Part[], mode: Mode, cur?: Part): Promise<string> {
  const chapters = parts.filter(p => p.kind === 'chapter' && !p.archived)
    const [plan, issues, chars, worlds] = await Promise.all([getPlan(story.id), listIssues(story.id), listCharacters(), listWorlds().catch(() => [])])
    const myWorlds = worlds.filter(w => w.storyIds.includes(story.id))
    const life = (c: (typeof chars)[number]) => CHARACTER_SECTIONS.map(s => { const t = sectionText(s, c.bible?.[s.k]); return t ? `${s.title}: ${t.replace(/\n/g, '; ')}` : '' }).filter(Boolean).join(' | ')
    const worldText = cut(myWorlds.map(w => `WORLD ${w.name}${w.description ? `: ${w.description}` : ''}\n${WORLD_SECTIONS.flatMap(s => (w.sections[s.k] ?? []).map(e => `- ${s.title}: ${sectionText(s, e).replace(/\n/g, '; ')}`)).join('\n')}`).join('\n\n'), 30000)
    const mine = chars.filter(c => c.storyIds.includes(story.id)), others = chars.filter(c => !c.storyIds.includes(story.id))
    const list = chapters.map((p, i) => {
      const sc = scenesOf(p)
      const opening = cut(scenesText(sc, 'en').replace(/^## .*$/gm, '').replace(/\s+/g, ' ').trim(), 350)
      return `${i + 1}. [chapter_id ${p.id}] ${p.title} (${p.words} words; scenes: ${sc.map(s => s.title).join(' | ')})${p.summary ? `\n   Summary: ${p.summary}` : ''}\n   Opens: ${opening}`
    }).join('\n')
    const whole = mode === 'ask' ? `\n\nFULL STORY TEXT (all chapters in order, English or Tamil where no English):\n${cut(chapters.map((p, i) => `=== CHAPTER ${i + 1} [chapter_id ${p.id}] ${p.title} ===\n${scenesText(scenesOf(p), 'en')}`).join('\n\n'), 180000)}` : ''
    const check = mode === 'ask' ? await getCheck(story.id).catch(() => null) : null
    const pend = check ? `\n\nPENDING ITEMS FROM THE LAST SYNC:\n${check.items.filter(i => i.state === 'pending').map(i => `- [${i.type}] ${i.title}: ${cut(i.detail ?? '', 400)}`).join('\n') || '(none)'}` : ''
    const open = cur?.kind === 'chapter' && mode !== 'ask' ? `\n\nOPEN CHAPTER [chapter_id ${cur.id}] ${cur.title}, full text (English and Tamil rows; "## " starts a scene):\n${cut(scenesText(scenesOf(cur), 'both'), 90000)}` : ''
    return `STORY: ${story.title} (${story.kind}${story.lang ? ', ' + story.lang : ''}, status ${story.status})${story.summary ? `\nSummary: ${story.summary}` : ''}${story.state ? `\nWhere it stands: ${story.state}` : ''}
\nSTORY PLAN:\n${plan.text ? cut(plan.text, 25000) : '(no plan yet)'}
\nCHAPTERS (in order):\n${list || '(no chapters yet)'}${open}${whole}${pend}
\nOPEN ISSUES:\n${issues.filter(i => i.status === 'open').slice(0, 60).map(i => `- [${i.kind}] ${i.title}${i.chapterId ? ` (chapter_id ${i.chapterId})` : ''}`).join('\n') || '(none)'}
\nCHARACTERS IN THIS STORY:\n${mine.map(c => `- [character_id ${c.id}] ${c.name}${c.role ? `, ${c.role}` : ''}${c.look ? `. Look: ${c.look}` : ''}${c.traits ? `. Traits: ${c.traits}` : ''}${c.born ? `. Born: ${c.born}` : ''}${life(c) ? `\n  Life story: ${cut(life(c), 2500)}` : ''}`).join('\n') || '(none recorded yet)'}${worldText ? `\n\nWORLD OF THIS STORY:\n${worldText}` : ''}
\nCHARACTER NAMES IN SHAN'S OTHER STORIES (keep new characters distinct from these):\n${others.map(c => c.name).join(', ') || '(none)'}`
}
