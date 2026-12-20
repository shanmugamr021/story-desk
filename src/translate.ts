// English ⇄ Tamil translation with Google's Gemini, through Firebase AI Logic (free Gemini Developer API tier).
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from 'firebase/ai'
import { app } from './data'
import type { RowType } from './scenes'

export const MODEL = 'gemini-3.6-flash'
let model: ReturnType<typeof getGenerativeModel> | null = null
const m = () => model ??= getGenerativeModel(getAI(app!, { backend: new GoogleAIBackend() }), {
  model: MODEL,
  systemInstruction: 'You translate story lines between English and Tamil for a bilingual story editor. Preserve tone, speaker voice and meaning; do not add or remove content. Tamil should be natural and readable, close to how the author writes, not stiff or literary unless the input is.',
  generationConfig: { responseMimeType: 'application/json', responseSchema: Schema.object({ properties: { en: Schema.string(), ta: Schema.string() } }), temperature: 0.3 },
})

/** Translates one paragraph. from 'en' fills Tamil; from 'ta' fills English. Context (story, chapter, scene) helps the tone. */
export async function translate(text: string, from: 'en' | 'ta', type: RowType, context: string): Promise<{ en: string; ta: string }> {
  const ask = from === 'en'
    ? 'The input is English. Return it unchanged in "en" and a natural Tamil translation in "ta".'
    : 'The input is Tamil. Return it unchanged in "ta" and a natural English translation in "en".'
  try {
    const r = await m().generateContent(`${ask}\n${context}\nKind of line: ${type}\n\nInput:\n${text}`)
    const j = JSON.parse(r.response.text()) as { en?: string; ta?: string }
    return { en: (from === 'en' ? text : j.en ?? '').trim(), ta: (from === 'ta' ? text : j.ta ?? '').trim() }
  } catch (e) {
    const s = String((e as Error)?.message ?? e)
    if (/api-not-enabled|firebasevertexai|firebaseml|AI Logic|PERMISSION_DENIED|403/i.test(s)) throw new Error('Translation is not switched on yet: Gemini needs to be enabled in your Firebase project (AI Logic).')
    if (/quota|429|RESOURCE_EXHAUSTED/i.test(s)) throw new Error('Gemini\'s free limit is used up for now. Try again in a minute.')
    throw new Error('Translation failed: ' + s.slice(0, 160))
  }
}
