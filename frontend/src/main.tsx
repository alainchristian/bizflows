import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App.tsx'
import { AppThemeShell } from './components/AppThemeShell.tsx'
import './index.css'

const queryClient = new QueryClient()

function RootProviders() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppThemeShell>
          <App />
        </AppThemeShell>
      </BrowserRouter>
    </QueryClientProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootProviders />
  </StrictMode>,
)
