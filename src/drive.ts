// Load a library file straight from your Google Drive: Google's own file picker opens, you pick the file,
// and the app reads only that file (the drive.file permission). Nothing in Drive is changed.
import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth'
import { firebaseConfig } from './config'
import { auth } from './data'

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { gapi?: any; google?: any } }

const APP_NUMBER = firebaseConfig.messagingSenderId

/** Asks Google, in a popup, for permission to open the files you pick. Returns a short-lived token. */
async function driveToken(): Promise<string> {
  const u = auth?.currentUser
  if (!u) throw new Error('Sign in first.')
  const p = new GoogleAuthProvider()
  p.addScope('https://www.googleapis.com/auth/drive.file')
  if (u.email) p.setCustomParameters({ login_hint: u.email })
  const r = await reauthenticateWithPopup(u, p)
  const t = GoogleAuthProvider.credentialFromResult(r)?.accessToken
  if (!t) throw new Error('Google did not give Drive permission.')
  return t
}

let pickerReady: Promise<void> | null = null
function loadPicker(): Promise<void> {
  return pickerReady ??= new Promise((ok, fail) => {
    const s = document.createElement('script')
    s.src = 'https://apis.google.com/js/api.js'
    s.onload = () => window.gapi.load('picker', { callback: () => ok(), onerror: () => fail(new Error('The Drive picker did not load.')) })
    s.onerror = () => { pickerReady = null; fail(new Error('The Drive picker did not load.')) }
    document.head.appendChild(s)
  })
}

/** Opens Google's picker on JSON files and resolves with the picked file's text, or null if you close it. */
export async function pickFromDrive(): Promise<string | null> {
  const [token] = await Promise.all([driveToken(), loadPicker()])
  const g = window.google.picker
  const id: string | null = await new Promise(res => {
    const view = new g.DocsView(g.ViewId.DOCS).setMimeTypes('application/json').setMode(g.DocsViewMode.LIST).setQuery('story-desk-library')
    new g.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(firebaseConfig.apiKey)
      .setAppId(APP_NUMBER)
      .setTitle('Pick your Story Desk library file')
      .setCallback((d: any) => {
        if (d.action === g.Action.PICKED) res(d.docs?.[0]?.id ?? null)
        else if (d.action === g.Action.CANCEL) res(null)
      })
      .build().setVisible(true)
  })
  if (!id) return null
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`Drive would not give the file (${r.status}).`)
  return r.text()
}

/** The private "00 Story Desk inbox" folder in My Stories, where other Claude chats drop chapters for Story Desk. */
export const INBOX_FOLDER = '1h7jkO8qhKy6OkglnpwopNbfB_pvxZJnV'

/** Opens Google's picker on the inbox folder; you select the files (Ctrl+A for all) and the app reads only those. */
export async function pickInboxFiles(): Promise<{ id: string; name: string; text: string }[] | null> {
  const [token] = await Promise.all([driveToken(), loadPicker()])
  const g = window.google.picker
  const docs: { id: string; name: string }[] | null = await new Promise(res => {
    const view = new g.DocsView(g.ViewId.DOCS).setParent(INBOX_FOLDER).setMode(g.DocsViewMode.LIST).setIncludeFolders(false)
    new g.PickerBuilder()
      .addView(view)
      .enableFeature(g.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(firebaseConfig.apiKey)
      .setAppId(APP_NUMBER)
      .setTitle('Story Desk inbox: select the chapters to bring in (Ctrl+A selects all)')
      .setCallback((d: any) => {
        if (d.action === g.Action.PICKED) res((d.docs ?? []).map((x: any) => ({ id: x.id, name: x.name })))
        else if (d.action === g.Action.CANCEL) res(null)
      })
      .build().setVisible(true)
  })
  if (!docs) return null
  return Promise.all(docs.map(async d => {
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(d.id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } })
    if (r.ok) return { ...d, text: await r.text() }
    // A Google Doc can't be downloaded as-is: read it as plain text.
    const x = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(d.id)}/export?mimeType=text/plain`, { headers: { Authorization: `Bearer ${token}` } })
    if (!x.ok) throw new Error(`Drive would not give "${d.name}" (${r.status}).`)
    return { ...d, text: await x.text() }
  }))
}

/** Opens Google's picker on CSV and JSON files; resolves with the picked file's name and text, or null. */
export async function pickDataFile(title: string): Promise<{ name: string; text: string } | null> {
  const [token] = await Promise.all([driveToken(), loadPicker()])
  const g = window.google.picker
  const d: { id: string; name: string } | null = await new Promise(res => {
    const view = new g.DocsView(g.ViewId.DOCS).setMimeTypes('text/csv,application/json,text/plain,application/vnd.ms-excel').setMode(g.DocsViewMode.LIST)
    new g.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(firebaseConfig.apiKey).setAppId(APP_NUMBER).setTitle(title)
      .setCallback((x: any) => { if (x.action === g.Action.PICKED) res({ id: x.docs[0].id, name: x.docs[0].name }); else if (x.action === g.Action.CANCEL) res(null) })
      .build().setVisible(true)
  })
  if (!d) return null
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(d.id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`Drive would not give the file (${r.status}).`)
  return { name: d.name, text: await r.text() }
}

/** Opens Google's picker on Story Desk sync files (newest first); resolves with the picked file's bytes, or null. */
export async function pickSyncFile(): Promise<{ name: string; bytes: ArrayBuffer } | null> {
  const [token] = await Promise.all([driveToken(), loadPicker()])
  const g = window.google.picker
  const d: { id: string; name: string } | null = await new Promise(res => {
    const view = new g.DocsView(g.ViewId.DOCS).setMode(g.DocsViewMode.LIST).setQuery('story-desk-sync')
    new g.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(firebaseConfig.apiKey).setAppId(APP_NUMBER)
      .setTitle('Pick the newest story-desk-sync file (from the Claude page)')
      .setCallback((x: any) => { if (x.action === g.Action.PICKED) res({ id: x.docs[0].id, name: x.docs[0].name }); else if (x.action === g.Action.CANCEL) res(null) })
      .build().setVisible(true)
  })
  if (!d) return null
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(d.id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`Drive would not give the file (${r.status}).`)
  return { name: d.name, bytes: await r.arrayBuffer() }
}

/** Saves a file to your Drive (the app can only add files; it sees just the ones it made or you picked). */
export async function uploadToDrive(name: string, bytes: Uint8Array, mime = 'application/gzip'): Promise<string> {
  const token = await driveToken()
  const fd = new FormData()
  fd.append('metadata', new Blob([JSON.stringify({ name, mimeType: mime })], { type: 'application/json' }))
  fd.append('file', new Blob([bytes as BlobPart], { type: mime }))
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd })
  if (!r.ok) throw new Error(`Drive would not save the file (${r.status}).`)
  return (await r.json()).id as string
}

/** The sync files this app saved (drive.file sees only its own), newest first. */
export async function listOwnSyncFiles(): Promise<{ id: string; name: string; modifiedTime: string }[]> {
  const token = await driveToken()
  const q = encodeURIComponent("name contains 'story-desk-sync' and name contains 'github' and trashed = false")
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=100&fields=files(id,name,modifiedTime)`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(`Drive would not list the sync files (${r.status}).`)
  return (await r.json()).files ?? []
}
/** Moves one of this app's own files to Drive's trash (you can restore it there for 30 days). */
export async function trashOwnFile(id: string) {
  const token = await driveToken()
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) })
  if (!r.ok) throw new Error(`Drive would not move an old sync file to the trash (${r.status}).`)
}
