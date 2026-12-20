// Today's one hour: a single writing task sized to about an hour, chosen from your book projects on your weekly rhythm,
// with skip and "find another". Candidates come from the stories in each project, their open issues and sync items.
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { getDb, type Part, type Story } from './data'
import type { Project } from './projects'
import { storyDone } from './projects'
import type { Issue } from './studio'

export interface Task { id: string; text: string; why: string; href: string; projectId?: string; storyId?: string; issue?: { title: string; detail?: string; kind?: string; chapterId?: string } }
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

/** Stories far enough along to work on in an hour: a novel or short story with real text that isn't finished. */
export const goodProgress = (s: Story) => ['novel', 'short'].includes(s.kind) && !storyDone(s) && (s.words ?? 0) >= 1500 && s.status !== 'parked'

/** Tasks only from stories with good progress: write the next part of the thinnest chapter, or fix one open issue. */
export function progressTasks(stories: Story[], partsBy: Record<string, Part[]>, issuesBy: Record<string, Issue[]>, first?: Project): Task[] {
  const pool = stories.filter(goodProgress).sort((a, b) => Number(first?.storyIds.includes(b.id)) - Number(first?.storyIds.includes(a.id)) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const out: Task[] = []
  for (const s of pool) {
    const ch = (partsBy[s.id] ?? []).filter(x => x.kind === 'chapter' && !x.archived)
    const written = ch.filter(c => c.words >= 300)
    const avg = written.length ? written.reduce((a, c) => a + c.words, 0) / written.length : 0
    const thin = ch.filter(c => avg && c.words < avg * 0.7).sort((a, b) => a.order - b.order)[0]
    if (thin) out.push({ id: `write-${s.id}-${thin.id}-${Math.floor(thin.words / 400)}`, storyId: s.id, text: `Write about 500 words of ${thin.title} in ${s.title}`,
      why: `It has ${thin.words.toLocaleString()} words while your chapters here run about ${Math.round(avg).toLocaleString()}.`, href: `#/s/${enc(s.id)}/${enc(thin.id)}` })
    for (const i of (issuesBy[s.id] ?? []).filter(i => i.status === 'open').slice(0, 6)) {
      const c = ch.find(x => x.id === i.chapterId)
      out.push({ id: `issue-${s.id}-${i.id}`, storyId: s.id, text: `Fix in ${s.title}${c ? `, ${c.title}` : ''}: ${i.title}`, why: 'An open issue in a story you have written a lot of.', href: c ? `#/s/${enc(s.id)}/${enc(c.id)}` : `#/s/${enc(s.id)}/_issues`, issue: { title: i.title, detail: i.detail, kind: i.kind, chapterId: i.chapterId } })
    }
  }
  // Mix writing and fixing so the first few suggestions are not all one kind.
  const w = out.filter(t => !t.issue), f = out.filter(t => t.issue), mixed: Task[] = []
  while (w.length || f.length) { if (w.length) mixed.push(w.shift()!); if (f.length) mixed.push(f.shift()!) }
  return mixed
}

/** One book or story at a time. While a focus is set, Today's one hour gives work only from it, every day,
 *  whatever the weekly rhythm says. `next` is the order you planned for after it. */
export interface FocusRef { kind: 'story' | 'project'; id: string }
export interface Focus { current: FocusRef | null; next: FocusRef[]; firstIssue?: string; updatedAt?: number }
/** Shan's plan of 20 Dec 2026: Nilavin Maraivil first, then the Boundaries collection, The Magic of My Love and Five Lands. */
export const DEFAULT_FOCUS: Focus = {
  current: { kind: 'story', id: 'nilavin-maraivil' },
  next: [{ kind: 'project', id: 'boundaries' }, { kind: 'story', id: 'magic-of-my-love' }, { kind: 'story', id: 'five-lands' }],
  firstIssue: 'When did the curse begin',
}
const focusDoc = () => doc(D(), 'home', 'focus')
export async function getFocus(): Promise<Focus> {
  const s = await getDoc(focusDoc())
  if (!s.exists()) return DEFAULT_FOCUS
  const v = s.data() as Focus
  return { current: v.current ?? null, next: v.next ?? [], firstIssue: v.firstIssue, updatedAt: v.updatedAt }
}
export async function saveFocus(f: Focus) { await setDoc(focusDoc(), JSON.parse(JSON.stringify({ ...f, updatedAt: Date.now() }))) }
export const sameRef = (a?: FocusRef | null, b?: FocusRef | null) => !!a && !!b && a.kind === b.kind && a.id === b.id
export function refTitle(r: FocusRef, stories: Story[], projects: Project[]) {
  return (r.kind === 'story' ? stories.find(s => s.id === r.id)?.title : projects.find(p => p.id === r.id)?.title) ?? r.id
}
export function focusStoryIds(r: FocusRef | null | undefined, projects: Project[]): string[] {
  if (!r) return []
  return r.kind === 'story' ? [r.id] : projects.find(p => p.id === r.id)?.storyIds ?? []
}

/** Tasks from the focus only: its open issues first (the one you chose to start with at the top), then the chapter that most needs words. */
export function focusTasks(f: Focus, stories: Story[], partsBy: Record<string, Part[]>, issuesBy: Record<string, Issue[]>, projects: Project[]): Task[] {
  const ids = focusStoryIds(f.current, projects)
  const fix: Task[] = [], write: Task[] = []
  const first = (f.firstIssue ?? '').toLowerCase()
  for (const id of ids) {
    const s = stories.find(x => x.id === id); if (!s || storyDone(s)) continue
    const ch = (partsBy[s.id] ?? []).filter(x => x.kind === 'chapter' && !x.archived).sort((a, b) => a.order - b.order)
    const open = (issuesBy[s.id] ?? []).filter(i => i.status === 'open').sort((a, b) => Number(!!first && b.title.toLowerCase().includes(first)) - Number(!!first && a.title.toLowerCase().includes(first)) || a.at - b.at)
    for (const i of open) {
      const c = ch.find(x => x.id === i.chapterId)
      fix.push({ id: `issue-${s.id}-${i.id}`, storyId: s.id, text: `Fix in ${s.title}${c ? `, ${c.title}` : ''}: ${i.title}`, why: `An open issue in ${s.title}, your focus.`, href: c ? `#/s/${enc(s.id)}/${enc(c.id)}` : `#/s/${enc(s.id)}/_issues`, issue: { title: i.title, detail: i.detail, kind: i.kind, chapterId: i.chapterId } })
    }
    const written = ch.filter(c => c.words >= 300)
    const avg = written.length ? written.reduce((a, c) => a + c.words, 0) / written.length : 0
    const thin = ch.find(c => c.words < 300) ?? ch.filter(c => avg && c.words < avg * 0.7)[0]
    if (thin) write.push({ id: `write-${s.id}-${thin.id}-${Math.floor(thin.words / 400)}`, storyId: s.id, text: `Write about 500 words of ${thin.title} in ${s.title}`,
      why: thin.words < 300 ? `This chapter has only ${thin.words.toLocaleString()} words so far.` : `It has ${thin.words.toLocaleString()} words while your chapters here run about ${Math.round(avg).toLocaleString()}.`, href: `#/s/${enc(s.id)}/${enc(thin.id)}` })
    else if (!ch.length) write.push({ id: `start-${s.id}`, storyId: s.id, text: `Start the first chapter of ${s.title}`, why: 'It has no chapter in the manuscript yet.', href: `#/s/${enc(s.id)}` })
  }
  return [...fix, ...write]
}
