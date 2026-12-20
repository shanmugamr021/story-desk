// Images for a scene or a character, in a side panel so the story text stays clean.
// Each has a saved illustration prompt (Claude can write it) and your own uploaded pictures.
import { useEffect, useRef, useState } from 'react'
import { askClaude, claudeLinked } from './claudeLink'
import { msg } from './Library'
import { addImage, ART_STYLES, type ArtStyle, deleteImage, getArt, listImages, saveArt, saveCharacter, shrinkImage, type Character, type Img } from './studio'
import { getStory, listParts, partText } from './data'

type Target =
  | { kind: 'scene'; storyId: string; chapterId: string; sceneId: string; title: string; text: string; cast: string }
  | { kind: 'character'; character: Character }

/** What the stories themselves say about a character: each story's summary and the passages that name them. */
async function storyFacts(c: Character): Promise<string> {
  const names = [c.name, ...(c.otherNames ?? '').split(/[,;/]/)].map(x => x.replace(/\(.*?\)/g, '').trim()).filter(x => [...x].length >= 3)
  const out: string[] = []
  for (const sid of c.storyIds.slice(0, 3)) {
    const [st, parts] = await Promise.all([getStory(sid), listParts(sid)])
    if (!st) continue
    const paras = parts.filter(p => !p.archived && (p.kind === 'chapter' || p.kind === 'draft')).flatMap(p => partText(p).split(/\n{2,}/))
    const hits = paras.filter(x => names.some(n => x.includes(n))).slice(0, 30)
    let body = hits.join('\n\n'); if (body.length > 7000) body = body.slice(0, 7000)
    out.push(`STORY: ${st.title}${st.lang ? ` (${st.lang})` : ''}\n${st.summary ? `Summary: ${st.summary}\n` : ''}${body ? `Passages that mention ${c.name}:\n${body}` : '(No passage names this character.)'}`)
  }
  return out.join('\n\n---\n\n') || '(No story text found.)'
}

export function ArtPanel({ target, onClose }: { target: Target; onClose: () => void }) {
  const [prompt, setPrompt] = useState<string | null>(null)
  const [saved, setSaved] = useState('')
  const [imgs, setImgs] = useState<Img[]>([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [big, setBig] = useState<Img | null>(null)
  const [style, setStyle] = useState<ArtStyle>(() => (localStorage.getItem('sd-art-style') as ArtStyle) in ART_STYLES ? localStorage.getItem('sd-art-style') as ArtStyle : 'line')
  const file = useRef<HTMLInputElement>(null)
  const key = target.kind === 'scene' ? target.sceneId : target.character.id
  const filter = target.kind === 'scene' ? { storyId: target.storyId, sceneId: target.sceneId } : { characterId: target.character.id }

  useEffect(() => {
    setPrompt(null); setErr('')
    const p = target.kind === 'scene' ? getArt(target.storyId, target.sceneId) : Promise.resolve(target.character.artPrompt ?? '')
    p.then(t => { setPrompt(t); setSaved(t) }, e => { setErr(msg(e)); setPrompt('') })
    listImages(filter).then(setImgs, e => setErr(msg(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const save = async (t = prompt ?? '') => {
    if (t === saved) return
    try {
      if (target.kind === 'scene') await saveArt(target.storyId, target.sceneId, t)
      else await saveCharacter({ ...target.character, artPrompt: t })
      setSaved(t)
    } catch (e) { setErr(msg(e)) }
  }
  const write = async () => {
    setBusy('Claude is writing the prompt…'); setErr('')
    try {
      const c = target.kind === 'character' ? target.character : null
      const subject = !c
        ? `the key moment of this scene, "${target.kind === 'scene' ? target.title : ''}". Characters and how they look: ${target.kind === 'scene' ? target.cast || '(not recorded; take it from the text)' : ''}\nScene text:\n${target.kind === 'scene' ? target.text.slice(0, 12000) : ''}`
        : `a character portrait of ${c.name}.\nCHARACTER CARD (Shan's own notes, the most reliable source):\n${[c.otherNames && `Other names: ${c.otherNames}`, c.role && `Role: ${c.role}`, c.look && `Look: ${c.look}`, c.traits && `Nature: ${c.traits}`, c.notes && `Notes: ${c.notes}`].filter(Boolean).join('\n')}\n\n${await storyFacts(c)}`
      const { text } = await askClaude(`Write one detailed prompt for an image generation model to illustrate ${subject}

Style to use: ${ART_STYLES[style].text}
Build the picture ONLY from the character card and the story text above: the job, the workplace and setting, the era, the age, the clothes and the look must match what they say. Never invent a job, a place, a period or a detail that contradicts them (for example, an IT employee is never shown in a government office). Where the card and the text say nothing, choose something plain and neutral that fits the story's time and place.
Describe composition, pose, expression, clothing and jewellery, setting and lighting in concrete visual terms. Keep every character visually distinct. Do not name or imitate any real artist, film or existing character. Reply with only the prompt, in English, under 180 words.`)
      const t = (text ?? '').trim(); setPrompt(t); await save(t)
    } catch (e) { setErr(msg(e)) } finally { setBusy('') }
  }
  const upload = async (f?: File) => {
    if (!f) return
    setBusy('Saving the picture…'); setErr('')
    try {
      const data = await shrinkImage(f)
      const base = { title: f.name.replace(/\.[^.]+$/, ''), kind: 'upload' as const, data, at: Date.now() }
      const meta = target.kind === 'scene' ? { storyId: target.storyId, chapterId: target.chapterId, sceneId: target.sceneId } : { characterId: target.character.id }
      const id = await addImage({ ...base, ...meta })
      setImgs(l => [{ ...base, ...meta, id }, ...l])
    } catch (e) { setErr(msg(e)) } finally { setBusy(''); if (file.current) file.current.value = '' }
  }
  const copy = () => navigator.clipboard.writeText(prompt ?? '').then(() => setBusy('Copied'), () => setErr('Select the prompt and copy it by hand.')).finally(() => setTimeout(() => setBusy(b => b === 'Copied' ? '' : b), 1500))

  return (
    <aside className="artpanel" aria-label="Images">
      <header className="ai-h">
        <strong>Images · {target.kind === 'scene' ? target.title : target.character.name}</strong>
        <span className="grow" />
        <button className="icon" title="Close" onClick={() => { save(); onClose() }}>✕</button>
      </header>
      <label className="muted tiny">Illustration prompt, for an image tool later</label>
      <textarea className="artprompt" rows={7} value={prompt ?? ''} disabled={prompt === null} onChange={e => setPrompt(e.target.value)} onBlur={() => save()}
        placeholder="Describe the picture: who is in it, what they wear, the place, the moment." />
      <div className="row tight">
        <select className="artstyle" aria-label="Picture style" value={style} onChange={e => { const v = e.target.value as ArtStyle; setStyle(v); try { localStorage.setItem('sd-art-style', v) } catch { /* private mode */ } }}>
          {(Object.keys(ART_STYLES) as ArtStyle[]).map(k => <option key={k} value={k}>{ART_STYLES[k].name}</option>)}
        </select>
        <button className="btn sm" disabled={!!busy || !claudeLinked()} title={claudeLinked() ? '' : 'Link Claude first'} onClick={write}>{prompt ? 'Rewrite with Claude' : 'Write with Claude'}</button>
        <button className="btn ghost sm" disabled={!prompt} onClick={copy}>Copy prompt</button>
        <span className="muted tiny">{prompt !== saved ? 'Saves when you click away' : prompt ? 'Saved' : ''}</span>
      </div>
      <div className="row tight">
        <button className="btn sm" disabled={!!busy} onClick={() => file.current?.click()}>Upload a picture</button>
        <input ref={file} type="file" accept="image/*" hidden onChange={e => upload(e.target.files?.[0])} />
      </div>
      {busy && <p className="muted tiny">{busy}</p>}
      {err && <p className="error small">{err}</p>}
      <div className="gallery">
        {imgs.map(i => (
          <figure key={i.id}>
            <button className="thumb" onClick={() => setBig(i)}><img src={i.data} alt={i.title} /></button>
            <figcaption><span>{i.title}</span><button className="link" onClick={async () => { if (!confirm('Delete this picture from Story Desk?')) return; await deleteImage(i.id); setImgs(l => l.filter(x => x.id !== i.id)) }}>Delete</button></figcaption>
          </figure>
        ))}
        {!imgs.length && <p className="muted tiny">No pictures yet.</p>}
      </div>
      {big && <div className="lightbox" onClick={() => setBig(null)} role="dialog" aria-label={big.title}><img src={big.data} alt={big.title} /></div>}
    </aside>
  )
}
