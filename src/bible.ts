// The writing bible moved from AI Director Studio: a character's life story in sections, and whole worlds.
// Field lists follow the studio's database (character.prisma, world.prisma) so its data imports one to one.

export type FieldKind = 'text' | 'long' | 'list'
export interface Field { k: string; label: string; kind: FieldKind; hint?: string }
/** A row-style list inside a section, like siblings or how the hair changes with age. */
export interface Rows { k: string; label: string; cols: Field[] }
export interface Section { k: string; title: string; fields: Field[]; rows?: Rows[] }

const t = (k: string, label: string, hint?: string): Field => ({ k, label, kind: 'text', hint })
const l = (k: string, label: string, hint?: string): Field => ({ k, label, kind: 'long', hint })
const ls = (k: string, label: string): Field => ({ k, label, kind: 'list', hint: 'One per line' })

export const CHARACTER_SECTIONS: Section[] = [
  { k: 'hometown', title: 'Hometown', fields: [t('city', 'Town or city'), t('state', 'State'), t('country', 'Country'), l('background', 'Background')] },
  { k: 'family', title: 'Family', fields: [t('father', 'Father'), t('mother', 'Mother')],
    rows: [{ k: 'siblings', label: 'Brothers and sisters', cols: [t('name', 'Name'), t('relation', 'Relation'), t('note', 'Note')] }] },
  { k: 'schooling', title: 'School years', fields: [t('preSchool', 'Pre-school'), t('primarySchool', 'Primary school'), t('highSchool', 'High school'),
    ls('lifeEvents', 'Events that shaped them'), ls('academicStrengths', 'Good at'), ls('academicWeaknesses', 'Struggled with')] },
  { k: 'collegeLife', title: 'College', fields: [t('collegeName', 'College'), t('degree', 'Degree'), t('location', 'Where'),
    ls('roommates', 'Roommates and friends'), ls('memorableMoments', 'Moments they remember'), ls('academicHighlights', 'Highlights'), ls('struggledWith', 'Struggled with')] },
  { k: 'currentLife', title: 'Life now', fields: [t('age', 'Age'), t('profession', 'Work'), t('company', 'Where they work'), t('location', 'Lives in'),
    l('lifestyle', 'Lifestyle'), t('relationshipStatus', 'Relationship'), ls('hobbies', 'Hobbies'), ls('values', 'What they value'),
    ls('traits', 'Traits'), ls('habits', 'Habits'), l('styleOutfits', 'How they dress'), l('signatureDetails', 'Signature details')] },
  { k: 'appearance', title: 'Appearance', fields: [t('skinTone', 'Skin tone'), t('complexion', 'Complexion'), t('eyeColor', 'Eyes'), t('noseShape', 'Nose'),
    t('lipShape', 'Lips'), t('jawline', 'Jawline'), l('facialFeatures', 'Face'), t('bodyType', 'Build'), t('posture', 'Posture'),
    t('hairColor', 'Hair colour'), t('hairTexture', 'Hair texture'), t('height', 'Height'), t('weight', 'Weight'), ls('uniqueTraits', 'Marks only they have')],
    rows: [
      { k: 'hairEvolutions', label: 'Hair over the years', cols: [t('ageLabel', 'Age'), t('description', 'Hair')] },
      { k: 'heightProgressions', label: 'Height over the years', cols: [t('ageLabel', 'Age'), t('height', 'Height')] },
      { k: 'clothingStyles', label: 'Clothes over the years', cols: [t('ageRange', 'Ages'), t('style', 'Style')] },
    ] },
  { k: 'reflection', title: 'In their own words', fields: [l('quote', 'A line they would say'), l('proudOf', 'Proud of')] },
]

/** World sections: each holds a list of entries (a place, a culture, an event…), each entry with these fields. */
export const WORLD_SECTIONS: Section[] = [
  { k: 'settings', title: 'Rules and facts', fields: [t('name', 'Name'), l('value', 'What is true'), l('description', 'Notes'), t('category', 'Kind')] },
  { k: 'locations', title: 'Places', fields: [t('name', 'Name'), l('description', 'Description'), t('partOf', 'Part of', 'The larger place it sits in'), t('coordinates', 'Where on the map')] },
  { k: 'cultures', title: 'Cultures and people', fields: [t('name', 'Name'), l('description', 'Description'), ls('traditions', 'Traditions'), ls('values', 'Values'), ls('conflicts', 'Conflicts')] },
  { k: 'organizations', title: 'Groups and families', fields: [t('name', 'Name'), t('type', 'Kind'), l('description', 'Description'), ls('members', 'Members'), ls('goals', 'Goals')] },
  { k: 'magicSystems', title: 'Beliefs, curses and powers', fields: [t('name', 'Name'), l('description', 'Description'), ls('rules', 'Rules'), ls('limitations', 'Limits'), ls('notablePractitioners', 'Who uses it')] },
  { k: 'technologySystems', title: 'Science and technology', fields: [t('name', 'Name'), l('description', 'Description'), ls('keyInventions', 'Key inventions'), ls('limitations', 'Limits')] },
  { k: 'importantEvents', title: 'Events', fields: [t('name', 'Name'), t('date', 'When'), l('description', 'What happened'), ls('relatedLocations', 'Where'), ls('involvedCharacters', 'Who'), l('impactSummary', 'What it changed')] },
  { k: 'timelines', title: 'Timelines', fields: [t('name', 'Name'), l('description', 'Description'), ls('eventIds', 'Events in order')] },
  { k: 'maps', title: 'Maps', fields: [t('name', 'Name'), l('description', 'Description'), t('imageUrl', 'Picture address'), l('notes', 'Notes')] },
  { k: 'visualAssets', title: 'Pictures and references', fields: [t('name', 'Name'), t('type', 'Kind'), t('url', 'Address'), l('description', 'Description')] },
  { k: 'loreSheets', title: 'Lore sheets', fields: [t('name', 'Name'), l('content', 'Content'), ls('linkedEntities', 'Linked to')] },
]

export type Value = string | string[]
export type Entry = Record<string, Value | Record<string, string>[] | undefined> & { id?: string }
export type CharacterBible = Record<string, Entry>
export type WorldSections = Record<string, Entry[]>

export const isEmpty = (v: unknown): boolean =>
  v == null || (typeof v === 'string' ? !v.trim() : Array.isArray(v) ? v.every(isEmpty) : typeof v === 'object' ? Object.entries(v as object).every(([k, x]) => k === 'id' || isEmpty(x)) : false)

/** How many sections of a character's life story have something written. */
export const filledSections = (b?: CharacterBible) => CHARACTER_SECTIONS.filter(s => b?.[s.k] && !isEmpty(b[s.k])).length

/** Plain-text version of a section, for reading and for Claude. */
export function sectionText(s: Section, e: Entry | undefined): string {
  if (!e || isEmpty(e)) return ''
  const out: string[] = []
  for (const f of s.fields) {
    const v = e[f.k]
    if (isEmpty(v)) continue
    out.push(`${f.label}: ${Array.isArray(v) ? (v as string[]).filter(Boolean).join('; ') : v}`)
  }
  for (const r of s.rows ?? []) {
    const list = (e[r.k] as Record<string, string>[] | undefined) ?? []
    const lines = list.filter(x => !isEmpty(x)).map(x => r.cols.map(c => x[c.k]).filter(Boolean).join(', '))
    if (lines.length) out.push(`${r.label}: ${lines.join('; ')}`)
  }
  return out.join('\n')
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
