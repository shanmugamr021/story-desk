// Book projects: a short story collection or a novel, with the stories that go in it, a target and a date.
// Home works out progress, a projected finish at one hour a day, and today's one-hour task from these.
import { collection, doc, getDocs, setDoc, writeBatch } from 'firebase/firestore'
import { getDb, type Part, type Story } from './data'

export interface Project {
  id: string; title: string; kind: 'collection' | 'novel'; lang?: string; note?: string
  storyIds: string[]; planned?: string[]; target: number; due?: string; days: number[]; order: number
}
const D = () => { const d = getDb(); if (!d) throw new Error('Not connected'); return d }
const col = () => collection(D(), 'projects')

// From the story plan of 20 Dec 2026: novel Mon to Wed, short stories Thu and Fri, Saturday rest, Sunday free.
const SEED: Project[] = [
  { id: 'nilavin', title: 'Nilavin Maraivil (நிலவின் மறைவில்)', kind: 'novel', lang: 'Tamil', note: 'First novel to finish: about 20 chapters, second draft through 2027.', storyIds: ['nilavin-maraivil', 'janu-rakesh-game'], target: 20, due: '2027-12', days: [1, 2, 3], order: 0 },
  { id: 'boundaries', title: 'வரம்பு (Boundaries)', kind: 'collection', lang: 'Tamil', note: 'Tamil stories about the limits family, custom and money put on a person. Varambu is the title story.', storyIds: ['varambu', 'yellow-tent', 'life-sketches'], planned: ['The mural (from the Malar and Mugilan game)', 'The pledge (Ananya\'s backstory)', 'New stories from Trichy and Karumandapam life'], target: 12, due: '2027-12', days: [4, 5], order: 1 },
  { id: 'rain', title: 'மழைக்காலச் சந்திப்புகள் (Rain meetings)', kind: 'collection', lang: 'English or bilingual', note: 'Lighter love stories where strangers meet in the rain. Most plots already exist.', storyIds: ['en-tara', 'tara-and-ayaan', 'unexpected-rain', 'game-adithya-kavya', 'game-siddharth-divya'], target: 10, days: [0], order: 2 },
]

export async function listProjects(): Promise<Project[]> {
  const s = await getDocs(col())
  if (s.empty) { const b = writeBatch(D()); SEED.forEach(({ id, ...rest }) => b.set(doc(col(), id), JSON.parse(JSON.stringify(rest)))); await b.commit().catch(() => {}); return SEED }
  return s.docs.map(d => ({ ...(d.data() as Omit<Project, 'id'>), id: d.id })).sort((a, b) => a.order - b.order)
}
export async function saveProject(p: Project) { const { id, ...rest } = p; await setDoc(doc(col(), id), JSON.parse(JSON.stringify(rest))) }

const DONE = ['finished', 'submitted', 'published']
export const storyDone = (s?: Story) => !!s && DONE.includes(s.status)
const HOURS_PER_STORY = 5, HOURS_PER_CHAPTER = 4

/** Done and total, and when it would finish at one hour on each of its days a week. */
export function progressOf(p: Project, stories: Story[], partsBy: Record<string, Part[]>) {
  if (p.kind === 'collection') {
    const done = p.storyIds.filter(id => storyDone(stories.find(s => s.id === id))).length
    const left = Math.max(0, p.target - done)
    return { done, total: p.target, unit: 'stories', ...finish(left * HOURS_PER_STORY, p.days.length || 1) }
  }
  const main = p.storyIds[0]
  const chapters = (partsBy[main] ?? []).filter(x => x.kind === 'chapter' && !x.archived && x.words >= 800).length
  const left = Math.max(0, p.target - chapters)
  return { done: chapters, total: p.target, unit: 'chapters', ...finish(left * HOURS_PER_CHAPTER, p.days.length || 1) }
}
function finish(hours: number, perWeek: number) {
  const weeks = hours / perWeek
  const at = new Date(Date.now() + weeks * 7 * 86400000)
  return { hoursLeft: hours, finishAt: at, perWeek }
}
export const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
