// Story Desk: your stories, read and edited in one place, kept in your own Firebase database.
import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { configured, translatorUrl } from './config'
import { signIn, signOutNow, watchUser } from './data'
import { Library } from './Library'
import { StoryPage } from './StoryPage'
import { CharactersPage } from './Extras'
import { claudeLinked, onLinkChange, openedByTranslator } from './claudeLink'

/** #/ is the library, #/s/<story> a story, #/s/<story>/<part> a part of it, #/s/<story>/<part>/<scene> a scene in a chapter. */
function useRoute() {
  const [h, setH] = useState(location.hash)
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const m = h.match(/^#\/s\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/)
  const d = (x?: string) => x ? decodeURIComponent(x) : undefined
  const c = h.match(/^#\/characters(?:\/([^/]+))?/)
  return m ? { story: d(m[1]), part: d(m[2]), scene: d(m[3]), chars: false } : { story: d(c?.[1]), part: undefined, scene: undefined, chars: !!c }
}
export const go = (story?: string, part?: string) => { location.hash = story ? `#/s/${encodeURIComponent(story)}${part ? '/' + encodeURIComponent(part) : ''}` : '#/' }

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [err, setErr] = useState('')
  const r = useRoute()
  useEffect(() => watchUser(setUser), [])
  if (!configured) return <Shell><div className="center card"><h1>Story Desk</h1><p>This app is not connected to its Firebase project yet.</p></div></Shell>
  if (user === undefined) return <Shell><p className="center muted">Opening…</p></Shell>
  if (!user) return (
    <Shell>
      <div className="center card signin">
        <h1>Story Desk</h1>
        <p>Your stories, novels and ideas, to read and edit anywhere. Only your own Google account can open them.</p>
        <button className="btn primary" onClick={() => signIn().catch(e => setErr(String(e?.message ?? e)))}>Sign in with Google</button>
        {err && <p className="error">{err}</p>}
      </div>
    </Shell>
  )
  return (
    <Shell user={user}>
      {r.chars ? <CharactersPage key={r.story ?? ''} storyId={r.story} /> : r.story ? <StoryPage id={r.story} partId={r.part} sceneId={r.scene} /> : <Library />}
    </Shell>
  )
}

function Shell({ user, children }: { user?: User; children: React.ReactNode }) {
  return (
    <>
      <header className="top">
        <a href="#/" className="brand"><span className="logo" aria-hidden>✒</span> Story Desk</a>
        {user && <a href="#/characters" className="toplink">Characters</a>}
        <ClaudeBadge />
        <ThemeToggle />
        {user && <span className="who">{user.displayName ?? user.email}<button className="btn ghost sm" onClick={() => signOutNow()}>Sign out</button></span>}
      </header>
      <main>{children}</main>
    </>
  )
}

/** Shows whether translate buttons go straight to the Claude translator tab. */
function ClaudeBadge() {
  const [, tick] = useState(0)
  useEffect(() => { const off = onLinkChange(() => tick(n => n + 1)); const t = setInterval(() => tick(n => n + 1), 3000); return () => { off(); clearInterval(t) } }, [])
  if (claudeLinked()) return <span className="badge ok" title="Translate buttons send paragraphs to the Claude translator tab">Claude linked</span>
  if (openedByTranslator()) return <LinkLost />
  return null
}

/** A tab opened by the translator can't open claude.ai itself (the browser blocks it), so this copies the translator's address for a new tab. */
function LinkLost() {
  const [state, setState] = useState<'' | 'copied' | 'show'>('')
  const copy = () => navigator.clipboard.writeText(translatorUrl).then(() => setState('copied'), () => setState('show'))
  return (
    <span className="linklost">
      <span className="badge warn">Claude link lost</span>
      <button className="btn sm" onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy translator link'}</button>
      {state === 'show' && <input className="urlbox" readOnly value={translatorUrl} onFocus={e => e.currentTarget.select()} autoFocus aria-label="Translator address" />}
      <span className="muted tiny linkhint">{state ? 'Paste it in a new tab (Ctrl+T) and press "Open Story Desk linked to Claude". It opens a new linked Story Desk tab; save here, then close this one.' : 'This tab can\'t be relinked'}</span>
    </span>
  )
}

function ThemeToggle() {
  const [t, setT] = useState(() => document.documentElement.dataset.theme || 'light')
  const flip = () => { const n = t === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('sd-theme', n) } catch { /* private mode */ } setT(n) }
  return <button className="btn ghost themetoggle" title={t === 'dark' ? 'Light theme' : 'Dark theme'} aria-label={t === 'dark' ? 'Light theme' : 'Dark theme'} onClick={flip}>{t === 'dark' ? '☀' : '☾'}</button>
}
