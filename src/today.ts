// Today's one hour: a single writing task sized to about an hour, chosen from your book projects on your weekly rhythm,
// with skip and "find another". Candidates come from the stories in each project, their open issues and sync items.
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { getDb, type Part, type Story } from './data'
import type { Project } from './projects'
import { storyDone } from './projects'
import type { Issue } from './studio'

export interface Task { id: string; text: string; why: string; href: string; projectId?: string }
export interface Today { date: string; taskId?: string; task?: Task; done?: boolean; skipped: string[]; rest?: boolean }
const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const ref = () => doc(D(), 'home', 'today')
export const todayKey = () => new Date().toLocaleDateString('en-CA')
const enc = encodeURIComponent

export async function getToday(): Promise<Today> {
  const s = await getDoc(ref()); const v = s.exists() ? s.data() as Today : null
  return v && v.date === todayKey() ? { ...v, skipped: v.skipped ?? [] } : { date: todayKey(), skipped: [] }
}
export async function saveToday(t: Today) { await setDoc(ref(), JSON.parse(JSON.stringify(t))) }

/** All one-hour tasks for a project, best first. */
export function tasksFor(p: Project, stories: Story[], partsBy: Record<string, Part[]>, issuesBy: Record<string, Issue[]>, pendingBy: Record<string, number>): Task[] {
  const out: Task[] = []
  const byId = (id: string) => stories.find(s => s.id === id)
  for (const sid of p.storyIds) {
    const s = byId(sid); if (!s) continue
    for (const i of (issuesBy[sid] ?? []).filter(i => i.status === 'open').slice(0, 3))
      out.push({ id: `issue-${sid}-${i.id}`, text: `Fix in ${s.title}: ${i.title}`, why: 'An open issue you saved. Fixing one is about an hour.', href: `#/s/${enc(sid)}/_issues`, projectId: p.id })
    if ((pendingBy[sid] ?? 0) > 0) out.push({ id: `sync-${sid}`, text: `Go through 10 of the ${pendingBy[sid]} sync suggestions for ${s.title}`, why: 'Accept the ones worth doing as issues and dismiss the rest.', href: `#/s/${enc(sid)}/_plan`, projectId: p.id })
  }
  if (p.kind === 'novel') {
    const sid = p.storyIds[0], s = byId(sid), ch = (partsBy[sid] ?? []).filter(x => x.kind === 'chapter' && !x.archived)
    if (s) {
      const short = ch.find(c => c.words < 800)
      if (short) out.unshift({ id: `write-${sid}-${short.id}`, text: `Write about 500 words of ${short.title}`, why: `${s.title} is your first novel. Two sessions of 30 minutes give about 500 Tamil words.`, href: `#/s/${enc(sid)}/${enc(short.id)}`, projectId: p.id })
      else out.unshift({ id: `next-${sid}-${ch.length + 1}`, text: `Plan chapter ${ch.length + 1} of ${s.title}: its scenes and what changes in it`, why: 'A one-page chapter plan makes the writing nights faster.', href: `#/s/${enc(sid)}/_plan`, projectId: p.id })
    }
  } else {
    for (const sid of p.storyIds) {
      const s = byId(sid); if (!s || storyDone(s)) continue
      const w = s.words ?? 0
      const t = s.status === 'revising' ? { text: `Read ${s.title} aloud and change 10 lines to your own voice`, why: 'A revising story is close to done. One read-aloud pass fits in an hour.' }
        : w < 600 || s.status === 'idea' ? { text: `Plan ${s.title}: the central moment, what the character loses, and 5 to 7 scenes`, why: 'Every story needs one central moment and one cost before drafting.' }
        : { text: `Write about 500 words of ${s.title}`, why: 'About an hour of drafting.' }
      out.push({ id: `story-${sid}-${s.status}-${Math.floor(w / 500)}`, ...t, href: `#/s/${enc(sid)}`, projectId: p.id })
    }
    for (const [i, title] of (p.planned ?? []).entries())
      out.push({ id: `planned-${p.id}-${i}`, text: `Start "${title}": write its one-line idea, the central moment and what is lost`, why: `It is planned for ${p.title} but has no story yet.`, href: '#/stories', projectId: p.id })
  }
  return out
}

/** The project for a weekday on your rhythm, or none on a rest day. */
export const projectFor = (projects: Project[], day = new Date().getDay()) => projects.find(p => p.days.includes(day))
