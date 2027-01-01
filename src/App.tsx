// Story Desk: your stories, read and edited in one place, kept in your own Firebase database.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { User } from 'firebase/auth'
import { configured, translatorUrl } from './config'
import { signIn, signOutNow, watchUser } from './data'
import { Library } from './Library'
import { StoryPage } from './StoryPage'
import { BooksPage, CharactersPage } from './Extras'
import { WorldsPage } from './WorldsPage'
import { MoveDataPage } from './move/MoveDataPage'
import { claudeLinked, onLinkChange, openedByTranslator } from './claudeLink'
import { RELEASES, VERSION } from './changelog'
import { InboxPage } from './Inbox'
import { Home } from './Home'
import { PlayPage } from './Play'
import { BookPage, ContestsPage, ExportPage, ReviewsPage } from './Tools'
import { listInbox } from './inbox'
import { ClaudeImport } from './claude/Bridge'
import { SyncButton } from './SyncButton'
import { Menu } from './Menu'
import { Drawer } from './Drawer'

/** #/ is the library, #/s/<story> a story, #/s/<story>/<part> a part of it, #/s/<story>/<part>/<scene> a scene in a chapter. */
function useRoute() {
  const [h, setH] = useState(location.hash)
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const m = h.match(/^#\/s\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/)
  const d = (x?: string) => x ? decodeURIComponent(x) : undefined
  const c = h.match(/^#\/characters(?:\/([^/]+))?/)
  const w = h.match(/^#\/worlds(?:\/([^/]+))?/)
  if (h.startsWith('#/move-data')) return { story: undefined, part: undefined, scene: undefined, chars: false, worlds: false, books: false, news: false, inbox: false, lib: false, play: false, contests: false, reviews: false, exp: undefined as string | undefined, book: undefined as string | undefined, move: true }
  return m ? { story: d(m[1]), part: d(m[2]), scene: d(m[3]), chars: false, worlds: false, books: false, news: false, inbox: false, lib: false, play: false, contests: false, reviews: false, exp: undefined as string | undefined, book: undefined as string | undefined } : { story: d(c?.[1] ?? w?.[1]), part: undefined, scene: undefined, chars: !!c, worlds: !!w, books: h.startsWith('#/books'), news: h.startsWith('#/whats-new'), inbox: h.startsWith('#/inbox'), lib: h.startsWith('#/stories'), play: h.startsWith('#/play'), contests: h.startsWith('#/contests'), reviews: h.startsWith('#/reviews'), exp: h.startsWith('#/export') ? (d(h.match(/^#\/export\/([^/]+)/)?.[1]) ?? '') : undefined, book: d(h.match(/^#\/book\/([^/]+)/)?.[1]) }
}
export const go = (story?: string, part?: string) => { location.hash = story ? `#/s/${encodeURIComponent(story)}${part ? '/' + encodeURIComponent(part) : ''}` : '#/stories' }

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [err, setErr] = useState('')
  const r = useRoute()
  useEffect(() => watchUser(setUser), [])
  // An answer sent from the Claude chat page by link lands in the story's Story Assistant once you're signed in.
  const [inNote, setInNote] = useState('')
  useEffect(() => {
    if (!user) return
    import('./chatBridge').then(b => b.takeLinkIn().then(x => x && b.deliver(x, 'link').then(
      n => setInNote(n ? `Your Claude chat sent ${n} change${n === 1 ? '' : 's'}. Check ${n === 1 ? 'it' : 'them'} in the Story Assistant and press Apply.` : 'Your Claude chat answer is in the Story Assistant.'),
      e => setInNote(String(e?.message ?? e)))))
  }, [user])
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
      {inNote && <p className="note slim innote">{inNote} <button className="link" onClick={() => setInNote('')}>Hide</button></p>}
      {'move' in r && r.move ? <MoveDataPage /> : r.book ? <BookPage projectId={r.book} /> : r.exp !== undefined ? <ExportPage projectId={r.exp || undefined} /> : r.contests ? <ContestsPage /> : r.reviews ? <ReviewsPage /> : r.play ? <PlayPage /> : r.inbox ? <InboxPage /> : r.news ? <WhatsNew /> : r.books ? <BooksPage /> : r.chars ? <CharactersPage key={r.story ?? ''} storyId={r.story} /> : r.worlds ? <WorldsPage key={r.story ?? ''} storyId={r.story} /> : r.story ? <StoryPage id={r.story} partId={r.part} sceneId={r.scene} /> : r.lib ? <Library /> : <Home />}
    </Shell>
  )
}

const NAV: [string, string][] = [['#/', 'Home'], ['#/stories', 'My stories'], ['#/characters', 'Characters'], ['#/worlds', 'Worlds'], ['#/books', 'Books'], ['#/play', 'Story Play'], ['#/contests', 'Contests']]
/** Which top link the current page belongs to, so it shows as the active tab. Story pages count as My stories. */
function navOf(h: string): string {
  const p = h.replace(/^#/, '') || '/'
  if (p === '/' || p === '') return '#/'
  if (p.startsWith('/characters')) return '#/characters'
  if (p.startsWith('/worlds')) return '#/worlds'
  if (p.startsWith('/books')) return '#/books'
  if (p.startsWith('/play')) return '#/play'
  if (p.startsWith('/contests') || p.startsWith('/reviews')) return '#/contests'
  if (p.startsWith('/inbox')) return '#/inbox'
  if (p.startsWith('/stories') || p.startsWith('/s/') || p.startsWith('/book/') || p.startsWith('/export')) return '#/stories'
  return ''
}
function useNav() {
  const [h, setH] = useState(location.hash)
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return navOf(h)
}

function Shell({ user, children }: { user?: User; children: React.ReactNode }) {
  const on = useNav()
  const [menu, setMenu] = useState(false)
  return (
    <>
      <header className="top">
        {user && <button className="navburger" aria-label="Open the menu" aria-expanded={menu} onClick={() => setMenu(true)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>}
        <a href="#/" className="brand"><span className="logo" aria-hidden>✒</span> Story Desk</a>
        {user && <TopNav on={on} />}
        <span className="topright">
          {import.meta.env.MODE === 'claude' && <span className="claudetools"><claude-people /><claude-comment /><claude-share /></span>}
          {user && <SyncButton />}
          <ClaudeBadge />
          <ThemeToggle />
          {user && import.meta.env.MODE !== 'claude' && <Menu cls="avatar" title={`Signed in as ${user.displayName ?? user.email ?? 'you'}`} face={<span aria-hidden>{[...(user.displayName ?? user.email ?? '?')][0].toUpperCase()}</span>}>
            <span className="menu-label">{user.displayName ?? user.email}</span>
            {import.meta.env.VITE_STORY_API && <a href="#/move-data">Move to the shared database</a>}
            <button onClick={() => signOutNow()}>Sign out</button>
          </Menu>}
        </span>
      </header>
      {user && <Drawer open={menu} onClose={() => setMenu(false)} label="Menu"><NavDrawer on={on} user={user} /></Drawer>}
      <main><ClaudeImport />{children}</main>
      <footer className="foot"><span>Story Desk v{VERSION}</span><a href="#/whats-new">What's new</a></footer>
    </>
  )
}

/** Shows whether translate buttons go straight to the Claude translator tab. */
function ClaudeBadge() {
  const [, tick] = useState(0)
  useEffect(() => { const off = onLinkChange(() => tick(n => n + 1)); const t = setInterval(() => tick(n => n + 1), 3000); return () => { off(); clearInterval(t) } }, [])
  if (import.meta.env.MODE === 'claude') return claudeLinked() ? <span className="badge ok claudebadge" title="Claude is built into this page">Claude</span> : null
  if (claudeLinked()) return <span className="badge ok claudebadge" title="Claude linked: translate buttons and the Story Assistant go to the Claude translator tab">Claude</span>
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

/** The phone menu: every page, Sync, the theme and your account, in a drawer from the left. */
function NavDrawer({ on, user }: { on: string; user: User }) {
  const n = useInboxCount()
  const [t, setT] = useState(() => document.documentElement.dataset.theme || 'quest')
  const pick = (id: string) => { document.documentElement.dataset.theme = id; try { localStorage.setItem('sd-theme-v2', id) } catch { /* private mode */ } setT(id) }
  return (
    <>
      <div className="drawer-head"><span className="brand"><span className="logo" aria-hidden>✒</span> Story Desk</span></div>
      <nav className="drawer-nav" aria-label="Pages">
        {[...NAV, ['#/inbox', 'Inbox'] as [string, string]].map(([href, label]) => <a key={href} href={href} className={on === href ? 'on' : ''} aria-current={on === href ? 'page' : undefined}>{label}{href === '#/inbox' && n > 0 ? <span className="count">{n}</span> : null}</a>)}
        {!openedByTranslator() && import.meta.env.MODE !== 'claude' && <a href={translatorUrl} target="_blank" rel="noopener">Claude translator ↗</a>}
      </nav>
      <span className="eyebrow drawer-sect">Sync</span>
      <div className="drawer-row"><SyncButton /></div>
      <span className="eyebrow drawer-sect">Theme</span>
      <div className="drawer-themes">{THEMES.map(x => <button key={x.id} className={t === x.id ? 'on' : ''} aria-pressed={t === x.id} onClick={() => pick(x.id)}><span className="swatch" style={{ ['--a' as string]: x.a, ['--b' as string]: x.b }} />{x.name}</button>)}</div>
      {import.meta.env.MODE !== 'claude' && <div className="drawer-foot"><span className="muted small">{user.displayName ?? user.email}</span><button className="btn sm" onClick={() => signOutNow()}>Sign out</button></div>}
    </>
  )
}

function useInboxCount() {
  const [n, setN] = useState(0)
  useEffect(() => { const f = () => listInbox().then(l => setN(l.filter(i => i.state === 'pending').length), () => {}); f(); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return n
}

/** The top links. Those that don't fit in the space left (a narrow window, or the Story Assistant open beside the page) move into a More menu, so no label ever wraps or hides under the buttons on the right. */
function TopNav({ on }: { on: string }) {
  const n = useInboxCount()
  const items: { href: string; label: string; count?: number; ext?: boolean }[] = [...NAV.map(([href, label]) => ({ href, label })), { href: '#/inbox', label: 'Inbox', count: n }]
  if (!openedByTranslator() && import.meta.env.MODE !== 'claude') items.push({ href: translatorUrl, label: 'Claude translator ↗', ext: true })
  const wrap = useRef<HTMLDivElement>(null)
  const widths = useRef<Record<string, number>>({})
  const [fit, setFit] = useState(items.length)
  const measure = () => {
    const w = wrap.current; if (!w) return
    w.querySelectorAll<HTMLElement>('[data-k]').forEach(el => { widths.current[el.dataset.k!] = el.offsetWidth })
    const nav = w.firstElementChild as HTMLElement, cs = getComputedStyle(nav)
    const gap = parseFloat(cs.columnGap) || 0
    const avail = w.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 2, more = 92
    const ws = items.map(i => (widths.current[i.href] ?? 110) + gap)
    const total = ws.reduce((a, x) => a + x, 0) - gap
    if (total <= avail) { setFit(items.length); return }
    let used = 0, k = 0
    while (k < ws.length && used + ws[k] + more <= avail) { used += ws[k]; k++ }
    setFit(Math.max(1, k))
  }
  const again = useRef(measure); again.current = measure
  useLayoutEffect(measure)
  useEffect(() => { const w = wrap.current; if (!w) return; const ro = new ResizeObserver(() => again.current()); ro.observe(w); return () => ro.disconnect() }, [])
  const link = (i: typeof items[number], menu = false) => i.ext
    ? <a key={i.href} data-k={menu ? undefined : i.href} href={i.href} className={menu ? '' : 'toplink'} target="_blank" rel="noopener">{i.label}</a>
    : <a key={i.href} data-k={menu ? undefined : i.href} href={i.href} className={menu ? (on === i.href ? 'on' : '') : `toplink${on === i.href ? ' active' : ''}`} aria-current={on === i.href ? 'page' : undefined}>{i.label}{i.count ? <span className="count">{i.count}</span> : null}</a>
  const shown = items.slice(0, fit), rest = items.slice(fit)
  return (
    <div className="navwrap" ref={wrap}>
      <nav className="toplinks" aria-label="Pages">
        {shown.map(i => link(i))}
        {rest.length > 0 && <Menu cls={`toplink navmore${rest.some(i => i.href === on) ? ' active' : ''}`} face={<>More{rest.some(i => i.count) ? <span className="count">{rest.reduce((a, i) => a + (i.count ?? 0), 0)}</span> : null} <span aria-hidden className="menu-caret">▾</span></>} title="More pages">{rest.map(i => link(i, true))}</Menu>}
      </nav>
    </div>
  )
}

function WhatsNew() {
  return (
    <div className="whatsnew">
      <h1 className="ptitle2">What's new</h1>
      <p className="muted small">Every Story Desk update, newest first. You are on version {VERSION}.</p>
      {RELEASES.map(r => (
        <section key={r.version} className="release">
          <h2 className="subh2"><span className="tag">v{r.version}</span> {r.title} <span className="tiny muted">{new Date(r.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span></h2>
          <ul>{r.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </section>
      ))}
    </div>
  )
}

const THEMES = [
  { id: 'quest', name: 'Quest', note: 'Cream, amber and ink, from Interview Quest', a: '#fdfbf7', b: '#f5b21b' },
  { id: 'light', name: 'Studio', note: 'Clean light, from AI Director Studio', a: '#f6f7f9', b: '#2563eb' },
  { id: 'dark', name: 'Studio dark', note: 'The same, for night work', a: '#121417', b: '#60a5fa' },
  { id: 'editorial', name: 'Editorial', note: 'Grey, black and vermilion, bold titles', a: '#e8e7e4', b: '#e3482b' },
  { id: 'paper', name: 'Paper', note: 'Warm page and maroon, like a Tamil book', a: '#f4eddc', b: '#8e2f2f' },
  { id: 'ink', name: 'Ink', note: 'Warm dark with amber', a: '#14110f', b: '#e0a458' },
]
function ThemeToggle() {
  const [t, setT] = useState(() => document.documentElement.dataset.theme || 'quest')
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!open) return; const f = (e: MouseEvent) => { if (!(e.target as Element).closest('.themepick')) setOpen(false) }; addEventListener('click', f); return () => removeEventListener('click', f) }, [open])
  const pick = (n: string) => { document.documentElement.dataset.theme = n; try { localStorage.setItem('sd-theme-v2', n) } catch { /* private mode */ } setT(n); setOpen(false) }
  return (
    <div className="themepick">
      <button className="btn ghost" title="Theme" aria-label="Choose a theme" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.6-1.7 0-.5-.2-.9-.5-1.2-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8h2.1A4.5 4.5 0 0 0 21 10.5C21 6.4 17 3 12 3z" /><circle cx="7.5" cy="10.5" r="1" /><circle cx="11" cy="7" r="1" /><circle cx="15.5" cy="7.5" r="1" /></svg>
      </button>
      {open && (
        <div className="thememenu" role="menu">
          {THEMES.map(x => (
            <button key={x.id} role="menuitemradio" aria-checked={t === x.id} className={t === x.id ? 'on' : ''} onClick={() => pick(x.id)}>
              <span className="swatch" style={{ ['--a' as string]: x.a, ['--b' as string]: x.b }} />
              <span>{x.name}<small>{x.note}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
