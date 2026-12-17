/** @jsxImportSource preact */
import type { JSX } from 'preact'

// Inline SVG icons only: the panel must never issue external asset requests.
export type IconName =
  | 'plus'
  | 'refresh'
  | 'shield'
  | 'lock'
  | 'copy'
  | 'trash'
  | 'spark'
  | 'terminal'
  | 'chevron'
  | 'search'
  | 'download'
  | 'upload'

export function Icon({
  name,
  size = 14
}: {
  name: IconName
  size?: number
}): JSX.Element {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round' as const,
    'stroke-linejoin': 'round' as const,
    'aria-hidden': true
  }
  switch (name) {
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      )
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
      )
    case 'shield':
      return (
        <svg {...common} stroke-width={2.2}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      )
    case 'lock':
      return (
        <svg {...common} stroke-width={2.2}>
          <rect width="18" height="11" x="3" y="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      )
    case 'copy':
      return (
        <svg {...common}>
          <rect width="12" height="12" x="9" y="9" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
        </svg>
      )
    case 'trash':
      return (
        <svg {...common}>
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
        </svg>
      )
    case 'spark':
      return (
        <svg {...common}>
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
        </svg>
      )
    case 'terminal':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="m7 9 3 3-3 3M13 15h4" />
        </svg>
      )
    case 'chevron':
      return (
        <svg {...common}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      )
    case 'search':
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      )
    case 'download':
      return (
        <svg {...common}>
          <path d="M12 4v11m0 0 4-4m-4 4-4-4M4 20h16" />
        </svg>
      )
    case 'upload':
      return (
        <svg {...common}>
          <path d="M12 20V9m0 0 4 4m-4-4-4 4M4 4h16" />
        </svg>
      )
  }
}

/** Card 2.0 reading-mode wireframes (inline SVG, currentColor driven). */
export function ModeWireframe({ mode }: { mode: string }): JSX.Element {
  if (mode === 'smart') {
    return (
      <svg width="88" height="42" viewBox="0 0 88 42" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="84" height="38" rx="5" stroke="currentColor" stroke-opacity="0.28" />
        <rect x="8" y="7" width="38" height="4" rx="2" fill="currentColor" fill-opacity="0.72" />
        <rect x="8" y="14" width="70" height="3" rx="1.5" fill="currentColor" fill-opacity="0.28" />
        <rect x="8" y="19" width="56" height="3" rx="1.5" fill="currentColor" fill-opacity="0.28" />
        <rect x="8" y="26" width="72" height="9" rx="3" fill="currentColor" fill-opacity="0.1" />
        <rect x="12" y="29" width="28" height="3" rx="1.5" fill="currentColor" fill-opacity="0.45" />
      </svg>
    )
  }
  if (mode === 'compact') {
    return (
      <svg width="88" height="42" viewBox="0 0 88 42" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="84" height="38" rx="5" stroke="currentColor" stroke-opacity="0.28" />
        <rect x="8" y="8" width="46" height="4" rx="2" fill="currentColor" fill-opacity="0.72" />
        <rect x="8" y="15" width="72" height="19" rx="4" fill="currentColor" fill-opacity="0.1" />
        <rect x="13" y="20" width="36" height="3" rx="1.5" fill="currentColor" fill-opacity="0.45" />
        <rect x="13" y="26" width="52" height="3" rx="1.5" fill="currentColor" fill-opacity="0.25" />
      </svg>
    )
  }
  if (mode === 'expanded') {
    return (
      <svg width="88" height="42" viewBox="0 0 88 42" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="84" height="38" rx="5" stroke="currentColor" stroke-opacity="0.28" />
        <rect x="8" y="7" width="40" height="4" rx="2" fill="currentColor" fill-opacity="0.72" />
        <rect x="8" y="14" width="72" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
        <rect x="8" y="20" width="66" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
        <rect x="8" y="26" width="70" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
        <rect x="8" y="32" width="48" height="3" rx="1.5" fill="currentColor" fill-opacity="0.32" />
      </svg>
    )
  }
  return (
    <svg width="88" height="42" viewBox="0 0 88 42" fill="none" aria-hidden="true">
      <rect x="6" y="5" width="64" height="13" rx="5" fill="currentColor" fill-opacity="0.1" />
      <rect x="12" y="10" width="44" height="3" rx="1.5" fill="currentColor" fill-opacity="0.45" />
      <rect x="6" y="22" width="74" height="14" rx="5" fill="currentColor" fill-opacity="0.1" />
      <rect x="12" y="27" width="56" height="3" rx="1.5" fill="currentColor" fill-opacity="0.45" />
    </svg>
  )
}
