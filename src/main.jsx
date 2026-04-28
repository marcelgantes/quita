import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import QuitaAI from './quita-ai.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QuitaAI />
  </StrictMode>
)
