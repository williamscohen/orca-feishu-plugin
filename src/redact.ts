// Replaces every known secret in text that may reach a panel, a log or a
// command result. Keeping this pure makes the guarantee easy to test.

/** Short values are skipped: replacing a 1–3 character "secret" would mangle text. */
export const MIN_REDACTABLE_SECRET_LENGTH = 4
export const REDACTED_PLACEHOLDER = '[已隐藏]'

export function redactSecrets(
  text: string,
  secrets: Iterable<string>
): string {
  if (!text) return text
  let redacted = text
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length < MIN_REDACTABLE_SECRET_LENGTH) continue
    if (!redacted.includes(secret)) continue
    redacted = redacted.split(secret).join(REDACTED_PLACEHOLDER)
  }
  return redacted
}
