/** @jsxImportSource preact */
import { useEffect, useState } from 'preact/hooks'
import type { ComponentChildren, JSX } from 'preact'
import { monogramFor, safeAvatarDataUri } from './format'
import type { Tone } from './state'


/**
 * Bot avatar: validates worker-supplied inline data URIs and falls back to a
 * two-character monogram. Never accepts remote URLs, so it cannot trigger an
 * external resource request from the panel webview.
 */
export function Avatar({
  name,
  dataUri,
  size = 'md',
  status,
  alt
}: {
  name: string
  dataUri?: string
  size?: 'sm' | 'md' | 'lg'
  status?: 'connected' | 'idle'
  alt?: string
}): JSX.Element {
  const safe = safeAvatarDataUri(dataUri)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [safe])
  const sizeClass = size === 'lg' ? ' avatar-lg' : size === 'sm' ? ' avatar-sm' : ''
  return (
    <span
      class={`avatar-box${sizeClass}`}
      role="img"
      aria-label={alt ?? name}
    >
      {safe && !failed ? (
        <img
          class="avatar-img"
          src={safe}
          alt=""
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span class="avatar-monogram" aria-hidden="true">
          {monogramFor(name)}
        </span>
      )}
      {status ? (
        <span class={`status-dot${status === 'connected' ? ' is-connected' : ''}`} />
      ) : null}
    </span>
  )
}

export function BrandMark(): JSX.Element {
  return (
    <svg class="brand-mark" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <rect x="2.5" y="4" width="12" height="9" rx="2.5" fill="currentColor" opacity="0.9" />
      <path d="M5.2 13.2v3.3l3.3-3.3z" fill="currentColor" opacity="0.9" />
      <rect
        x="9.5"
        y="9.5"
        width="12"
        height="8.5"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
      />
      <path
        d="M18.2 18.2v2.8l-2.9-2.8z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export function Chevron(): JSX.Element {
  return (
    <svg class="select-chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="m4 6 4 4 4-4"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export function StatusPill({
  tone,
  dot,
  children
}: {
  tone: Tone
  dot?: boolean
  children: ComponentChildren
}): JSX.Element {
  return (
    <span class={`pill pill-${tone}`}>
      {dot ? <span class="pill-dot" /> : null}
      {children}
    </span>
  )
}

export function Card({
  title,
  description,
  actions,
  children
}: {
  title?: ComponentChildren
  description?: ComponentChildren
  actions?: ComponentChildren
  children: ComponentChildren
}): JSX.Element {
  return (
    <section class="card">
      {title || description || actions ? (
        <header class="card-head">
          <div class="card-head-text">
            {title ? <h2 class="card-title">{title}</h2> : null}
            {description ? <p class="card-desc">{description}</p> : null}
          </div>
          {actions ? <div class="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  )
}

export function Field({
  label,
  hint,
  htmlFor,
  children
}: {
  label: ComponentChildren
  hint?: ComponentChildren
  htmlFor?: string
  children: ComponentChildren
}): JSX.Element {
  return (
    <div class="field">
      <label class="field-label" for={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p class="field-hint">{hint}</p> : null}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ComponentChildren
  hint?: ComponentChildren
  disabled?: boolean
}): JSX.Element {
  return (
    <label class={`switch-row ${disabled ? 'is-disabled' : ''}`}>
      <span class="switch-text">
        <span class="switch-label">{label}</span>
        {hint ? <span class="switch-hint">{hint}</span> : null}
      </span>
      <button
        type="button"
        class="switch"
        role="switch"
        aria-checked={checked ? 'true' : 'false'}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span class="switch-thumb" />
      </button>
    </label>
  )
}


/** Bare pill switch used by the desktop rail, narrow top bar and grouped rows. */
export function SwitchButton({
  checked,
  onChange,
  disabled,
  label,
  title
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label?: string
  title?: string
}): JSX.Element {
  return (
    <button
      type="button"
      class="switch"
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span class="switch-thumb" />
    </button>
  )
}

export function Alert({
  tone = 'danger',
  children
}: {
  tone?: 'danger' | 'warning' | 'info'
  children: ComponentChildren
}): JSX.Element {
  return (
    <div class={`alert alert-${tone}`} role="alert">
      {children}
    </div>
  )
}

export function Toast({
  text,
  tone,
  lifted
}: {
  text: string
  tone: 'success' | 'danger' | 'info'
  /** Sit above the floating save bar when it is visible. */
  lifted?: boolean
}): JSX.Element {
  return (
    <div class={`toast toast-${tone} ${lifted ? 'toast-lifted' : ''}`} role="status" aria-live="polite">
      {text}
    </div>
  )
}

export function Modal({
  title,
  children,
  confirmLabel,
  secondaryLabel,
  cancelLabel,
  danger,
  busy,
  onConfirm,
  onSecondary,
  onCancel
}: {
  title: ComponentChildren
  children: ComponentChildren
  confirmLabel: ComponentChildren
  /** An optional middle choice, such as discarding a draft. */
  secondaryLabel?: ComponentChildren
  cancelLabel?: ComponentChildren
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onSecondary?: () => void
  onCancel: () => void
}): JSX.Element {
  return (
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label={String(title)}>
      <div class="modal">
        <h2 class="modal-title">{title}</h2>
        <div class="modal-body">{children}</div>
        <div class="modal-actions">
          <button type="button" class="btn" onClick={onCancel} disabled={busy}>
            {cancelLabel ?? '取消'}
          </button>
          {secondaryLabel !== undefined ? (
            <button type="button" class="btn" onClick={onSecondary} disabled={busy}>
              {secondaryLabel}
            </button>
          ) : null}
          <button
            type="button"
            class={danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function Skeleton({ width, height }: { width: string; height: string }): JSX.Element {
  return <div class="skeleton" style={{ width, height }} />
}

export function EmptyState({
  title,
  hint
}: {
  title: ComponentChildren
  hint?: ComponentChildren
}): JSX.Element {
  return (
    <div class="empty">
      <p class="empty-title">{title}</p>
      {hint ? <p class="empty-hint">{hint}</p> : null}
    </div>
  )
}
