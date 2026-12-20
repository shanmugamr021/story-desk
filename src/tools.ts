// Data for the writing tools: continuity checks, contests, story timelines and book reviews. All in your own Firestore.
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { getDb, partText, type Part } from './data'
import type { Character } from './studio'

const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const clean = <T extends object>(o: T) => JSON.parse(JSON.stringify(o)) as T
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

// ---------- Continuity ----------
export interface SpellRule { wrong: string; right: string; note?: string }
/** Spelling rules built in; your own rules are kept in your database (settings/spelling). */
export const BASE_RULES: SpellRule[] = []
export async function getRules(): Promise<SpellRule[]> {
  const d = await getDoc(doc(D(), 'settings', 'spelling'))
  return d.exists() ? (d.data().rules as SpellRule[]) ?? [] : []
}
export async function saveRules(rules: SpellRule[]) { await setDoc(doc(D(), 'settings', 'spelling'), { rules: clean(rules), at: Date.now() }) }

export interface ContItem { id: string; kind: 'spelling' | 'name' | 'timeline' | 'thread' | 'other'; title: string; detail?: string; chapterId?: string; count?: number; state?: 'open' | 'added' | 'dismissed' }
export interface ContCheck { at: number; local: ContItem[]; claude?: ContItem[]; claudeAt?: number }
export async function getCont(sid: string): Promise<ContCheck | null> { const d = await getDoc(doc(D(), 'stories', sid, 'meta', 'continuity')); return d.exists() ? d.data() as ContCheck : null }
export async function saveCont(sid: string, c: ContCheck) { await setDoc(doc(D(), 'stories', sid, 'meta', 'continuity'), clean(c)) }

function lev(a: string, b: string): number {
  const A = [...a], B = [...b]
  if (Math.abs(A.length - B.length) > 2) return 9
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j)
  for (let i = 1; i <= A.length; i++) {
    const cur = [i]
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[B.length]
}
const TA = /[\u0B80-\u0BFF]/
const stripPunct = (w: string) => w.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '')

/** Checks every chapter against the spelling rules and the story's character names, without Claude. */
export function localCheck(chapters: Part[], rules: SpellRule[], cast: Character[]): ContItem[] {
  const out: ContItem[] = []
  const texts = chapters.map(p => ({ p, t: partText(p) }))
  for (const r of rules) {
    if (!r.wrong.trim()) continue
    const hits = texts.map(({ p, t }) => ({ p, n: t.split(r.wrong).length - 1 })).filter(x => x.n > 0)
    if (hits.length) out.push({ id: 'sp-' + r.wrong, kind: 'spelling', title: `"${r.wrong}" should be "${r.right}"`, detail: `${r.note ? r.note + '. ' : ''}Found in ${hits.map(h => `${h.p.title} (${h.n})`).join(', ')}.`, chapterId: hits[0].p.id, count: hits.reduce((a, h) => a + h.n, 0) })
  }
  // Names: words that are one letter away from a character's name, and aren't one of that character's known names.
  const known = new Set<string>()
  const names: string[] = []
  for (const c of cast) for (const n of [c.name, ...(c.otherNames ?? '').split(/[,;/]/)].map(x => x.trim()).filter(Boolean)) {
    for (const w of n.split(/\s+/).map(stripPunct)) if ([...w].length >= 4) { known.add(w); names.push(w) }
  }
  // With no characters linked, the names come from the text itself: capitalised words that come up often and never in lower case.
  if (!names.length) {
    const freq = new Map<string, number>(), lower = new Set<string>()
    for (const { t } of texts) for (const raw of t.split(/\s+/)) { const w = stripPunct(raw); if (!w || TA.test(w)) continue; if (/^[A-Z][a-z]{3,}$/.test(w)) freq.set(w, (freq.get(w) ?? 0) + 1); else lower.add(w.toLowerCase()) }
    for (const [w, n] of [...freq].sort((a, b) => b[1] - a[1])) if (n >= 6 && !lower.has(w.toLowerCase()) && !names.some(x => lev(x, w) === 1)) { known.add(w); names.push(w) }
  }
  if (!names.length) return out
  const found = new Map<string, { name: string; by: Map<string, number> }>()
  for (const { p, t } of texts) for (const raw of t.split(/\s+/)) {
    const w = stripPunct(raw)
    if ([...w].length < 4 || known.has(w)) continue
    const ta = TA.test(w)
    if (!ta && !/^[A-Z]/.test(w)) continue
    for (const n of names) {
      if (TA.test(n) !== ta) continue
      if (ta) {
        if ([...names].some(k => w.startsWith(k))) break // the name with a case ending
        const head = [...w].slice(0, [...n].length).join('')
        if (head === n || lev(head, n) !== 1) continue
      } else if (lev(w, n) !== 1 || w.toLowerCase() === n.toLowerCase() + 's') continue
      const key = ta ? [...w].slice(0, [...n].length).join('') : w
      const f = found.get(key) ?? { name: n, by: new Map() }
      f.by.set(p.id, (f.by.get(p.id) ?? 0) + 1); found.set(key, f)
      break
    }
  }
  for (const [w, f] of found) {
    const list = [...f.by].map(([pid, n]) => `${chapters.find(c => c.id === pid)?.title} (${n})`)
    out.push({ id: 'nm-' + w, kind: 'name', title: `"${w}" looks like a different spelling of ${f.name}`, detail: `Found in ${list.join(', ')}. If it's a new name, add it under the character's other names to stop this warning.`, chapterId: [...f.by.keys()][0], count: [...f.by.values()].reduce((a, b) => a + b, 0) })
  }
  return out
}
export const CONT_ASK = (title: string, cast: string, timeline: string, chapters: string) => `You are a careful continuity editor for the story "${title}". Read every chapter below and find only real continuity problems:
- timeline: dates, ages, days, seasons or the order of events that contradict each other between chapters
- name: a character, place or object named or spelt two ways, or a character who knows something before they could
- thread: a promise, mystery, object or relationship set up in one chapter that is never picked up again (a dropped thread)
Ignore style and grammar. Skip anything you are not sure is a real contradiction.
Characters: ${cast || 'none listed'}
${timeline ? 'Timeline notes: ' + timeline + '\n' : ''}Reply with JSON only: {"items":[{"kind":"timeline|name|thread","title":"one short line","detail":"what each chapter says, quoting a few words, and a fix","chapter":"the chapter title where it shows first"}]}. At most 15 items, the most serious first. Write in English; quote Tamil as it is.

${chapters}`

// ---------- Contests ----------
export interface Contest {
  id: string; name: string; url?: string; deadline?: string; minWords?: number; maxWords?: number; lang?: string; rules?: string
  storyId?: string; partIds?: string[]; entryLang?: 'ta' | 'en'; status: 'thinking' | 'writing' | 'sent' | 'result'; note?: string; order: number
}
const contests = () => collection(D(), 'contests')
export async function listContests(): Promise<Contest[]> {
  const s = await getDocs(contests())
  return s.docs.map(d => ({ ...(d.data() as Omit<Contest, 'id'>), id: d.id })).sort((a, b) => a.order - b.order)
}
export async function saveContest(c: Contest) { const { id, ...rest } = c; await setDoc(doc(contests(), id), clean(rest)) }
export async function deleteContest(id: string) { await deleteDoc(doc(contests(), id)) }

// ---------- Timeline ----------
export interface Land { id: string; name: string; ta?: string; heroine?: string; color: string }
export interface Era { id: string; name: string; from: number; to: number; note?: string }
export interface TItem { id: string; title: string; land: string; year: number; partId?: string; note?: string; order: number }
export interface Timeline { unit: string; lands: Land[]; eras: Era[]; items: TItem[]; at?: number; labels?: Record<string, string>; placeWord?: string }
/** A cleared timeline (from Clear draft and timeline) reads as no timeline, so the page offers to build a new one. */
export async function getTimeline(sid: string): Promise<Timeline | null> { const d = await getDoc(doc(D(), 'stories', sid, 'meta', 'timeline')); return d.exists() && !(d.data() as { cleared?: boolean }).cleared ? d.data() as Timeline : null }
export async function saveTimeline(sid: string, t: Timeline) { await setDoc(doc(D(), 'stories', sid, 'meta', 'timeline'), clean({ ...t, at: Date.now() })) }
/** The five Tamil lands (ஐந்திணை) as a starting point; everything else about the story lives only in your database. */
export function thinaiTemplate(): Timeline {
  return {
    unit: 'Year', eras: [], items: [],
    lands: [
      { id: 'kurinji', name: 'Kurinji', ta: 'குறிஞ்சி', color: '#7c6cf0' },
      { id: 'mullai', name: 'Mullai', ta: 'முல்லை', color: '#2f9e6e' },
      { id: 'marutham', name: 'Marutham', ta: 'மருதம்', color: '#c9862b' },
      { id: 'neithal', name: 'Neithal', ta: 'நெய்தல்', color: '#2f7fd1' },
      { id: 'paalai', name: 'Paalai', ta: 'பாலை', color: '#c8553d' },
    ],
  }
}

// ---------- Book reviews ----------
export interface Review { id: string; bookId?: string; bookTitle: string; author?: string; text: string; rating?: number; lang?: string; state: 'draft' | 'finished'; written?: string; source?: 'here' | 'gemini' | 'paste'; at: number; updatedAt: number }
const reviews = () => collection(D(), 'reviews')
export async function listReviews(): Promise<Review[]> {
  const s = await getDocs(reviews()); return s.docs.map(d => ({ ...(d.data() as Omit<Review, 'id'>), id: d.id }))
}
export async function saveReview(r: Omit<Review, 'id' | 'updatedAt' | 'at'> & { id?: string; at?: number }): Promise<string> {
  const id = r.id ?? newId(); const { id: _x, ...rest } = r; void _x
  await setDoc(doc(reviews(), id), clean({ ...rest, at: r.at ?? Date.now(), updatedAt: Date.now() })); return id
}
export async function deleteReview(id: string) { await deleteDoc(doc(reviews(), id)) }

export const TL_COLORS = ['#7c6cf0', '#2f9e6e', '#c9862b', '#2f7fd1', '#c8553d', '#b5539a', '#5b8c2a', '#8a6d3b']
export const TIMELINE_ASK = (title: string, summary: string, plan: string, chapters: string) => `You are laying out the timeline of Shan's story "${title}" for his writing app. Use ONLY what the story text, summary and plan below say. Do not invent events, dates, ages or places.
Find: the periods the story moves between (for example "Shenba's girlhood" and "the present"), the main places, and each event or scene in story order, with the chapter it is in.
For "when": use real years if the story gives them. If it does not, use the order of time as small numbers (1, 2, 3...) and give each number a short label such as "Shenba is 12" or "Present day". Flashbacks keep their own earlier time.
Reply with JSON only: {"unit": "Year" or "", "periods": [{"name": string, "from": number, "to": number, "note": string}], "places": [{"name": string}], "labels": {"<number>": "<label>"}, "events": [{"title": "one short line", "place": "<a place name>", "when": number, "chapter": "<exact chapter title or empty>", "note": "one line"}]}. At most 40 events. Write in English; keep Tamil names as they are.

Summary: ${summary || '(none)'}
Plan: ${plan || '(none)'}

${chapters}`
