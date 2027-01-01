// Builds Story Desk as a Claude page: Firebase is swapped for Claude's own storage, and Claude is built in.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: { alias: [
    { find: /^firebase\/firestore$/, replacement: here('./src/claude/firestore.ts') },
    { find: /^firebase-real\/firestore$/, replacement: here('./src/claude/firestore.ts') },
    { find: /^firebase\/auth$/, replacement: here('./src/claude/auth.ts') },
    { find: /^firebase\/app$/, replacement: here('./src/claude/app.ts') },
  ] },
  build: { outDir: 'dist-claude', emptyOutDir: true, sourcemap: false },
})
