import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

try { document.documentElement.dataset.theme = localStorage.getItem('sd-theme-v2') || 'quest' } catch { document.documentElement.dataset.theme = 'quest' }

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
