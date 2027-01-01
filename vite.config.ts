import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// With VITE_STORY_API set (the shared database's address), the website keeps its data there and uses Firebase only
// to sign in: firebase/firestore is swapped for src/api/firestore.ts. Without it, the website uses Firestore as before.
// "firebase-real/firestore" always means the real Firestore, for the one-time move of your data.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const realFirestore = fileURLToPath(import.meta.resolve('firebase/firestore'))
const useApi = Boolean(process.env.VITE_STORY_API)

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: [
      { find: /^firebase-real\/firestore$/, replacement: realFirestore },
      ...(useApi ? [{ find: /^firebase\/firestore$/, replacement: here('./src/api/firestore.ts') }] : []),
    ],
  },
})
