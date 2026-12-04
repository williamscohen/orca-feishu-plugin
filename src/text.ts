// Shared text hygiene for logs, panel/card text and handoff bodies.
//
// Feishu display names, group names and message text are untrusted. C1 control
// characters (U+0080..U+009F), bidi overrides (U+202A..U+202E, U+2066..U+2069)
// and other invisible format characters can disguise a log line, a status card
// or a handoff body. Each surface gets the treatment it needs: single-line
// text folds everything into a space, while a handoff body keeps `\n` and `\t`
// so Markdown code blocks still render.

/** A high surrogate not followed by a low one, or a low one without a high one. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

// ZWNJ / ZWJ are meaningful in Persian, Hindi and joined emoji, so they stay.
// Built from code points to keep this source file free of invisible literals.
const ZWNJ = String.fromCharCode(0x200c)
const ZWJ = String.fromCharCode(0x200d)

/**
 * Orca's UNRENDERABLE_RUN for chat names and single-line UI/log text:
 * whitespace, all Cc (C0, DEL and C1), Zl, Zp and non-joiner Cf collapse into
 * one space.
 */
const INLINE_UNRENDERABLE_RUN = new RegExp(
  String.raw`(?:[\s\p{Cc}\p{Zl}\p{Zp}]|(?!(?:${ZWNJ}|${ZWJ}))\p{Cf})+`,
  'gu'
)

/**
 * Folds every unrenderable run into one space so the result is a single line.
 * Callers that care about a fallback or a length budget still trim/truncate.
 */
export function collapseInlineUnrenderable(value: string): string {
  return value.replace(LONE_SURROGATE, '').replace(INLINE_UNRENDERABLE_RUN, ' ')
}

/** C0 controls except `\t`/`\n` (so `\r` is dropped too), DEL, and C1 controls. */
const HANDOFF_CONTROLS = /[\u0000-\u0008\u000B-\u001F\u007F\u0080-\u009F]/g
/** Every Cf except ZWNJ/ZWJ. */
const HANDOFF_FORMAT = new RegExp(
  String.raw`(?!(?:${ZWNJ}|${ZWJ}))\p{Cf}`,
  'gu'
)
const LINE_SEPARATORS = new RegExp(
  `[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`,
  'g'
)

/**
 * Sanitizes untrusted text for a handoff body without destroying Markdown:
 * `\n` and `\t` survive, while NUL, other C0/C1 controls, bidi and other
 * non-joiner format characters are removed. ZWNJ/ZWJ stay. Unicode line and
 * paragraph separators become normal newlines.
 */
export function sanitizeHandoffText(value: string): string {
  return value
    // A lone surrogate cannot be written to disk as itself: the OS replaces it
    // with U+FFFD while the in-memory string keeps the original, so a handoff
    // body would never match the transcript and every reply would time out.
    // Drop it here so the written and matched strings stay identical.
    .replace(LONE_SURROGATE, '')
    .replace(HANDOFF_CONTROLS, '')
    .replace(HANDOFF_FORMAT, '')
    .replace(LINE_SEPARATORS, '\n')
}
