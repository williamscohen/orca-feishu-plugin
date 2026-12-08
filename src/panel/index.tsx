/** @jsxImportSource preact */
import { render } from 'preact'
import './styles.css'
import { App } from './app'
import { NO_FRAME_MESSAGE, frameApi } from './api'

function showFatal(message: string): void {
  const root = document.getElementById('root')
  if (!root) return
  const box = document.createElement('div')
  box.className = 'fatal'
  const title = document.createElement('strong')
  title.textContent = 'Feishu Bridge 面板无法打开'
  const detail = document.createElement('p')
  detail.textContent = message
  box.append(title, detail)
  root.replaceChildren(box)
}

function applyTheme(colorScheme: 'light' | 'dark'): void {
  const root = document.documentElement
  root.classList.toggle('dark', colorScheme === 'dark')
  root.classList.toggle('light', colorScheme !== 'dark')
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    // Ignore failed image/script resource loads; only surface real script errors.
    if (event.target && event.target !== window) return
    showFatal(String(event.error ?? event.message ?? '未知错误'))
  })
}

const root = document.getElementById('root')
const frame = frameApi()

if (!root) {
  // Nothing to render into; the host served a broken document.
} else if (!frame) {
  showFatal(NO_FRAME_MESSAGE)
} else {
  try {
    // Custom editors must answer Orca's document-ready handshake or the host
    // times out and refuses to open the tab. This panel is not an editor and
    // never reads the document, but calling get() once is enough; the right
    // sidebar has no document API, so the optional call is skipped there.
    if (frame.document?.get) {
      void frame.document.get().catch(() => {})
    }
    frame.on('theme', ({ colorScheme }) => applyTheme(colorScheme))
    // Preact appends to #root instead of replacing its children, so the
    // first-paint boot text in index.html would survive as a trailing <p>,
    // adding page height and leaving stale loading text below the app.
    root.replaceChildren()
    render(<App />, root)
  } catch (error) {
    showFatal(String(error))
  }
}
