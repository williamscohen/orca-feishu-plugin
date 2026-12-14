// One bounded, offset-preserving code-region mask shared by outbound images
// and files.
//
// Markdown is not parsed here; only the regions that can hide a link are
// blanked in place (newlines survive, so a match offset still maps to the
// original reply):
// - fenced blocks: up to three leading spaces, ``` or ~~~ runs of >=3. A
//   closing fence must use the same character, at least as many characters,
//   and contain only whitespace afterwards. ```` ``` note ```` therefore
//   stays inside an open block instead of closing it early.
// - indented blocks: a line starting with four spaces or a tab begins one only
//   at the start of the reply or after a blank line (CommonMark: an indented
//   block cannot interrupt a paragraph).
// - inline spans: a backtick run closes only at the next run of the same
//   length; unmatched runs stay literal.
//
// The scan is linear in the reply length and allocates only the mask and one
// line-state array; it is intentionally not a CommonMark parser.

export function maskCodeSpans(text: string): string {
  const masked = text.split('')
  const blank = (start: number, end: number): void => {
    for (let index = start; index < end && index < masked.length; index += 1) {
      if (masked[index] !== '\n' && masked[index] !== '\r') masked[index] = ' '
    }
  }

  const lines = text.split('\n')
  const lineMask: boolean[] = Array.from({ length: lines.length }, () => false)
  let fence: { char: string; length: number } | null = null
  let indented = false
  let previousBlank = true

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    // A CRLF reply keeps its `\r` in the line; fence syntax is checked without
    // it while the mask offsets still include it.
    const syntax = line.endsWith('\r') ? line.slice(0, -1) : line
    if (fence) {
      lineMask[index] = true
      const close = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(syntax)
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) {
        fence = null
        indented = false
        // A closed fence is a block boundary: an indented code block may start
        // on the very next line without a blank line in between.
        previousBlank = true
      } else {
        previousBlank = false
      }
      continue
    }

    const open = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(syntax)
    if (open && !(open[1]![0] === '`' && open[2]!.includes('`'))) {
      fence = { char: open[1]![0]!, length: open[1]!.length }
      lineMask[index] = true
      indented = false
      previousBlank = false
      continue
    }

    if (line.trim() === '') {
      // Blank lines may sit inside an indented block and do not end it.
      previousBlank = true
      continue
    }

    // An ATX heading is also a block boundary, so a four-space line directly
    // after it is an indented code block, not paragraph continuation.
    if (/^[ \t]{0,3}#{1,6}(?:[ \t]|$)/.test(syntax)) {
      indented = false
      previousBlank = true
      continue
    }

    const startsIndented = /^(?: {4}|[ \t]*\t)/.test(line)
    if (startsIndented && (indented || previousBlank)) {
      indented = true
      lineMask[index] = true
    } else {
      indented = false
    }
    previousBlank = false
  }

  let offset = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    if (lineMask[index]) blank(offset, offset + line.length)
    offset += line.length + 1
  }

  // Inline code in the remaining (unmasked) text. Runs are paired by exact
  // length, so a shorter run inside a span is literal, as CommonMark says.
  const runs = [...masked.join('').matchAll(/`+/g)].map((match) => ({
    start: match.index ?? 0,
    length: match[0].length
  }))
  for (let index = 0; index < runs.length; index += 1) {
    const opener = runs[index]!
    if (masked[opener.start] !== '`') continue
    let close = index + 1
    while (
      close < runs.length &&
      (runs[close]!.length !== opener.length || masked[runs[close]!.start] !== '`')
    ) {
      close += 1
    }
    if (close >= runs.length) continue
    const closer = runs[close]!
    blank(opener.start, closer.start + closer.length)
    index = close
  }

  return masked.join('')
}
