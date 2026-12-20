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
