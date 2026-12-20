// Read-aloud engine, self-contained so other apps can reuse it.
// Two engines: the browser's own voices (free; Edge's "Online (Natural)" voices sound best), or Azure neural voices
// with your own Azure Speech key and region, kept only in this browser's storage.

import { IN_CLAUDE, cap } from './claude/runtime'

export type Lang = 'ta' | 'en'
export type Engine = 'browser' | 'azure' | 'claude'
/** Claude's own voices, used when Story Desk runs as a Claude page. */
export const CLAUDE_VOICES = [{ id: 'buttery', label: 'Buttery' }, { id: 'airy', label: 'Airy' }, { id: 'glassy', label: 'Glassy' }, { id: 'rounded', label: 'Rounded' }]
/* eslint-disable @typescript-eslint/no-explicit-any */
let tts: any = null
export const claudeVoiceReady = () => !!tts
if (IN_CLAUDE) cap('tts').then(t => { tts = t })
export interface VoiceSettings {
  engine: Engine; rate: number; claudeVoice?: string
  browser: Partial<Record<Lang, string>>
  azure: { key: string; region: string; ta: string; en: string }
}
export const AZURE_VOICES: Record<Lang, { id: string; label: string }[]> = {
  ta: [{ id: 'ta-IN-PallaviNeural', label: 'Pallavi (woman)' }, { id: 'ta-IN-ValluvarNeural', label: 'Valluvar (man)' }],
  en: [{ id: 'en-IN-NeerjaNeural', label: 'Neerja (woman)' }, { id: 'en-IN-PrabhatNeural', label: 'Prabhat (man)' }],
}
const KEY = 'sd-voice-settings'
export function loadSettings(): VoiceSettings {
  const d: VoiceSettings = { engine: IN_CLAUDE ? 'claude' : 'browser', claudeVoice: '', rate: 1, browser: {}, azure: { key: '', region: '', ta: AZURE_VOICES.ta[0].id, en: AZURE_VOICES.en[0].id } }
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...d, ...s, browser: { ...d.browser, ...s.browser }, azure: { ...d.azure, ...s.azure } } } catch { return d }
}
export function saveSettings(s: VoiceSettings) { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode */ } }

/** Higher is more natural: Microsoft online neural voices, then Google's network voices, then local voices. */
export function scoreVoice(v: SpeechSynthesisVoice, lang: Lang): number {
  const n = v.name.toLowerCase(), l = v.lang.toLowerCase().replace('_', '-')
  if (!l.startsWith(lang)) return -1
  let s = 0
  if (n.includes('online') && n.includes('natural')) s += 100
  else if (n.includes('neural') || n.includes('natural')) s += 80
  else if (n.startsWith('google')) s += 50
  else if (!v.localService) s += 40
  if (l.endsWith('-in')) s += 20
  return s
}
export const rankVoices = (all: SpeechSynthesisVoice[], lang: Lang) => all.filter(v => scoreVoice(v, lang) >= 0).sort((a, b) => scoreVoice(b, lang) - scoreVoice(a, lang) || a.name.localeCompare(b.name))
export const isNatural = (v: SpeechSynthesisVoice | undefined, lang: Lang) => !!v && scoreVoice(v, lang) >= 60
export const voiceLabel = (v: SpeechSynthesisVoice) => v.name.replace(/^Microsoft\s+/, '').replace(/\s*-\s*[^-]*\([^)]*\)\s*$/, '').replace(/\s*\(Natural\)/, ' (natural)')

export function getVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([])
  const now = speechSynthesis.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise(r => { const f = () => { speechSynthesis.removeEventListener('voiceschanged', f); r(speechSynthesis.getVoices()) }; speechSynthesis.addEventListener('voiceschanged', f); setTimeout(() => r(speechSynthesis.getVoices()), 1500) })
}

/** Splits text into sentence groups short enough for every engine. */
export function chunks(t: string, max = 220): string[] {
  const parts = t.replace(/\s+/g, ' ').match(/[^.!?।]+[.!?।"”’]*\s*/g) ?? [t]
  const out: string[] = []
  for (const p of parts) { const last = out[out.length - 1]; if (last && last.length + p.length < max) out[out.length - 1] = last + p; else out.push(p) }
  return out.map(s => s.trim()).filter(Boolean)
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)

/** Speaks one piece of text at a time; stop() cancels whatever is playing or waiting. */
export class Speaker {
  private token = 0
  private ttsOff = false
  private ttsOn = false
  private audio: HTMLAudioElement | null = null
  private cache = new Map<string, Promise<string>>()
  constructor(public s: VoiceSettings, public voices: SpeechSynthesisVoice[] = []) {}
  browserVoice(lang: Lang) { const r = rankVoices(this.voices, lang); return r.find(v => v.name === this.s.browser[lang]) ?? r[0] }
  /** Azure: one request per paragraph, fetched ahead so the next one is ready. */
  private azureUrl(text: string, lang: Lang): Promise<string> {
    const { key, region } = this.s.azure, voice = this.s.azure[lang]
    const id = `${voice}|${this.s.rate}|${text}`
    const hit = this.cache.get(id); if (hit) return hit
    const pct = Math.round((this.s.rate - 1) * 100)
    const ssml = `<speak version="1.0" xml:lang="${lang === 'ta' ? 'ta-IN' : 'en-IN'}"><voice name="${voice}"><prosody rate="${pct >= 0 ? '+' : ''}${pct}%">${esc(text)}</prosody></voice></speak>`
    const p = fetch(`https://${region.trim().toLowerCase()}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': key.trim(), 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3' }, body: ssml,
    }).then(async r => { if (!r.ok) throw new Error(r.status === 401 ? 'Azure refused the key. Check the key and region in voice settings.' : `Azure voice error ${r.status}`); return URL.createObjectURL(await r.blob()) })
    p.catch(() => this.cache.delete(id))
    this.cache.set(id, p); if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value!)
    return p
  }
  prefetch(text: string, lang: Lang) { if (this.s.engine === 'azure' && this.s.azure.key && this.s.azure.region) this.azureUrl(text, lang).catch(() => {}) }
  async speak(text: string, lang: Lang): Promise<void> {
    const t = ++this.token
    if (this.s.engine === 'claude' && tts && !this.ttsOff) {
      try {
        this.ttsOn = true
        await tts.speak(text.slice(0, 2000), { ...(this.s.claudeVoice ? { voice: this.s.claudeVoice } : {}), rate: Math.max(0.7, Math.min(1.5, this.s.rate)), language: lang })
        return
      } catch (e: any) {
        if (t !== this.token || e?.code === 'viewer_stopped' || e?.code === 'cancelled') return
        if (e?.code === 'not_granted') this.ttsOff = true
        else if (e?.code === 'rate_limited') throw new Error('Claude\'s voice is busy. Wait a moment, then press play again.')
        else if (e?.code !== 'busy') throw new Error('Claude\'s voice stopped. Press play to try again.')
      } finally { this.ttsOn = false }
    }
    if (this.s.engine === 'azure' && this.s.azure.key && this.s.azure.region) {
      const url = await this.azureUrl(text, lang)
      if (t !== this.token) return
      await new Promise<void>((res, rej) => { const a = new Audio(url); this.audio = a; a.onended = () => res(); a.onerror = () => rej(new Error('Could not play the Azure voice.')); a.play().catch(rej) })
      return
    }
    const v = this.browserVoice(lang)
    for (const c of chunks(text)) {
      if (t !== this.token) return
      await new Promise<void>(res => {
        const u = new SpeechSynthesisUtterance(c); u.lang = v?.lang ?? (lang === 'ta' ? 'ta-IN' : 'en-IN'); if (v) u.voice = v; u.rate = this.s.rate
        u.onend = () => res(); u.onerror = () => res(); speechSynthesis.speak(u)
      })
    }
  }
  pause() { if (this.s.engine === 'claude' && tts && this.ttsOn) { try { tts.pause() } catch { /* fine */ } return } if (this.audio && !this.audio.paused) this.audio.pause(); else speechSynthesis.pause() }
  resume() { if (this.s.engine === 'claude' && tts && this.ttsOn) { try { tts.resume() } catch { /* fine */ } return } if (this.audio && this.audio.paused && !this.audio.ended) this.audio.play().catch(() => {}); else speechSynthesis.resume() }
  stop() { this.token++; if (tts && this.ttsOn) { try { tts.stop() } catch { /* fine */ } } if (this.audio) { this.audio.pause(); this.audio = null } if ('speechSynthesis' in window) speechSynthesis.cancel() }
  get busy() { return this.token }
}
