import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeCliText } from '../src/cli'
import { buildProgressCard } from '../src/progress'
import { collapseInlineUnrenderable, sanitizeHandoffText } from '../src/text'

// Built from code points so this file contains no invisible literals.
const code = (value: number): string => String.fromCharCode(value)
const NEL = code(0x0085)
const RLO = code(0x202e)
const LRI = code(0x2066)
const LS = code(0x2028)
const ZWNJ = code(0x200c)
const ZWJ = code(0x200d)
const NUL = code(0)
const C1_BIDI = new RegExp(
  `[${code(0x80)}-${code(0x9f)}${code(0x202a)}-${code(0x202e)}` +
    `${code(0x2066)}-${code(0x2069)}]`
)

test('inline text folds C1, bidi and separators into one line', () => {
  const out = collapseInlineUnrenderable(`a${NEL}b${RLO}c${LS}d${LRI}e`)
  assert.equal(out, 'a b c d e')
  assert.doesNotMatch(out, C1_BIDI)
})

test('sanitizeCliText drops C1/bidi and stays on one line', () => {
  assert.equal(sanitizeCliText(`a${NEL}b${RLO}c\nc`), 'a b c c')
  assert.doesNotMatch(sanitizeCliText(`x${LRI}y`), C1_BIDI)
})

test('handoff text keeps newlines and tabs but drops controls', () => {
  const out = sanitizeHandoffText(
    `\`\`\`ts\n\tconst a = 1\n\`\`\`\na${RLO}b${NEL}c${NUL}d`
  )
  assert.ok(out.includes('```ts\n\tconst a = 1\n```'), 'code block and tab survive')
  assert.ok(out.includes('abcd'))
  assert.doesNotMatch(out, C1_BIDI)
  assert.equal(out.includes(NUL), false)
})

test('handoff text drops CR: CRLF becomes LF and a bare CR disappears', () => {
  assert.equal(sanitizeHandoffText('a\r\nb'), 'a\nb')
  assert.equal(sanitizeHandoffText('a\rb'), 'ab')
})

test('handoff text drops an unpaired surrogate', () => {
  const high = code(0xd800)
  const out = sanitizeHandoffText(`a${high}b`)
  assert.equal(out, 'ab')
  assert.equal(out.includes(high), false)
})

test('ZWNJ and ZWJ are preserved', () => {
  const joined = `a${ZWNJ}b${ZWJ}c`
  assert.equal(collapseInlineUnrenderable(joined), joined)
  assert.equal(sanitizeHandoffText(joined), joined)
})

test('a progress card drops C1/bidi from untrusted text', () => {
  const card = buildProgressCard({
    status: 'working',
    botName: `Bot${RLO}`,
    startedAt: 0,
    now: 0,
    view: {
      steps: [],
      thinking: `a${NEL}b${RLO}c`,
      pending: `x${LRI}y`,
      error: `e${RLO}f`
    }
  })
  assert.doesNotMatch(JSON.stringify(card), C1_BIDI)
})
