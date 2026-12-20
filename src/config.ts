// The Firebase web config for your own project. These values only name the project; they are not secrets.
// Who may read and write is decided by the Firestore security rules in the Firebase console, not here.
export const firebaseConfig = {
  apiKey: 'AIzaSyAeEALeKN11lC2MXQtnU9W8yA36rP9sUV4',
  authDomain: 'story-desk-bf1a2.firebaseapp.com',
  projectId: 'story-desk-bf1a2',
  storageBucket: 'story-desk-bf1a2.firebasestorage.app',
  messagingSenderId: '435762825248',
  appId: '1:435762825248:web:f2ba40a410126a14a01445',
}
export const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId)
/** Shan's Claude translator page (a private Claude artifact). Story Desk copies rows to the clipboard; the page translates them with Claude. */
export const translatorUrl = 'https://claude.ai/artifact/27pVuu9gG5p7RinNHZGDPm'
