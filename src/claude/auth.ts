// Stand-in for firebase/auth inside the Claude page: the person viewing the page in Claude is the writer. No sign-in.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { cap } from './runtime'
export interface User { uid: string; displayName: string | null; email: string | null }
export class GoogleAuthProvider {
  addScope(_s: string) { return this }
  setCustomParameters(_p: object) { return this }
  static credentialFromResult(_r: unknown): { accessToken?: string } | null { return null }
}
export const getAuth = (_app?: unknown) => ({ currentUser: null as User | null })
let me: Promise<User> | null = null
function who(): Promise<User> {
  return me ??= cap<any>('user').then(async u => {
    let name: string | null = null, uid = 'me'
    try { const p = await u?.me?.(); name = p?.name ?? p?.displayName ?? null } catch { /* fine */ }
    try { uid = (await u?.id?.()) ?? 'me' } catch { /* fine */ }
    return { uid, displayName: name, email: null }
  })
}
export function onAuthStateChanged(_auth: unknown, cb: (u: User | null) => void) {
  let live = true; who().then(u => { if (live) cb(u) }); return () => { live = false }
}
export const signInWithPopup = async (..._a: unknown[]) => ({ user: await who() })
export const signOut = async (..._a: unknown[]) => {}
export const reauthenticateWithPopup = async (..._a: unknown[]): Promise<any> => { throw new Error('Picking a file from Drive works only in the GitHub version of Story Desk. Here, choose a downloaded file instead.') }
