import test from 'node:test'
import assert from 'node:assert/strict'
import type { LogEntryView, SessionBindingView } from '../src/protocol'
import { AVATAR_MAX_DATA_URI_LENGTH } from '../src/bot-avatar'
import {
  BINDING_SCOPE_FILTERS,
  LOG_LEVEL_FILTERS,
  MAX_AVATAR_DATA_URI_LENGTH,
  countAllowlistIds,
  countBindingsByScope,
  filterBindings,
  filterLogEntries,
  formatDuration,
  formatLocalDateTime,
  formatLocalTime,
  formatLogsText,
  formatRelativeTime,
  metricCount,
  monogramFor,
  normalizeGroupOverrides,
  relativeTimeParts,
  safeAvatarDataUri,
  systemCaState,
  trustSummary
} from '../src/panel/format'

const PNG_URI = 'data:image/png;base64,iVBORw0KGgo='

test('safeAvatarDataUri accepts bounded inline raster data URIs', () => {
  assert.equal(safeAvatarDataUri(PNG_URI), PNG_URI)
  assert.equal(safeAvatarDataUri('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ')
  assert.equal(safeAvatarDataUri('data:image/webp;base64,UklGRg=='), 'data:image/webp;base64,UklGRg==')
  assert.equal(safeAvatarDataUri('data:image/gif;base64,R0lGODlh'), 'data:image/gif;base64,R0lGODlh')
})

test('safeAvatarDataUri rejects remote URLs, SVG and malformed payloads', () => {
  for (const value of [
    undefined,
    null,
    123,
    '',
    'https://example.com/avatar.png',
    'http://127.0.0.1/avatar.png',
    '//example.com/avatar.png',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html;base64,PGh0bWw+',
    'data:image/png;base64,',
    'data:image/png;base64,abc',
    'data:image/png;base64,ab cd',
    'data:image/png;base64,====',
    'data:image/png;base64,AAAA\n',
    'data:image/png;base64,AAAA;',
    'data:image/png,raw',
    'data:image/png;base64,AAAAA'
  ]) {
    assert.equal(safeAvatarDataUri(value), undefined, `expected rejection for ${String(value)}`)
  }
})

test('safeAvatarDataUri rejects payloads above the length bound', () => {
  assert.equal(MAX_AVATAR_DATA_URI_LENGTH, 700_000)
  assert.equal(MAX_AVATAR_DATA_URI_LENGTH, AVATAR_MAX_DATA_URI_LENGTH)
  const prefix = 'data:image/png;base64,'
  const exact = prefix + 'A'.repeat(MAX_AVATAR_DATA_URI_LENGTH - prefix.length)
  assert.equal(safeAvatarDataUri(exact), exact)
  const over = prefix + 'A'.repeat(MAX_AVATAR_DATA_URI_LENGTH - prefix.length + 1)
  assert.equal(safeAvatarDataUri(over), undefined)
})

test('monogramFor derives a two-character fallback', () => {
  assert.equal(monogramFor('Test App'), 'TA')
  assert.equal(monogramFor('  test   app  '), 'TA')
  assert.equal(monogramFor('Feishu'), 'FE')
  assert.equal(monogramFor('飞书助手'), '飞书')
  assert.equal(monogramFor(''), 'FB')
  assert.equal(monogramFor('   '), 'FB')
  assert.equal(monogramFor(null), 'FB')
  assert.equal(monogramFor(undefined), 'FB')
  assert.equal(monogramFor('🚀 Rocket'), '🚀R')
})

test('formatDuration renders compact durations and a dash fallback', () => {
  assert.equal(formatDuration(0), '0 ms')
  assert.equal(formatDuration(420), '420 ms')
  assert.equal(formatDuration(999), '999 ms')
  assert.equal(formatDuration(1000), '1 s')
  assert.equal(formatDuration(3200), '3.2 s')
  assert.equal(formatDuration(59_999), '60 s')
  assert.equal(formatDuration(60_000), '1m 00s')
  assert.equal(formatDuration(125_000), '2m 05s')
  assert.equal(formatDuration(3_600_000), '1h 00m')
  assert.equal(formatDuration(4_320_000), '1h 12m')
  assert.equal(formatDuration(86_400_000), '1d 0h')
  assert.equal(formatDuration(90_000_000), '1d 1h')
  assert.equal(formatDuration(-1), '—')
  assert.equal(formatDuration(Number.NaN), '—')
  assert.equal(formatDuration(Number.POSITIVE_INFINITY), '—')
  assert.equal(formatDuration(null), '—')
  assert.equal(formatDuration(undefined), '—')
})

test('local time formatters use wall-clock digits and reject invalid values', () => {
  const at = new Date(2026, 11, 17, 9, 5, 7).getTime()
  assert.equal(formatLocalTime(at), '09:05:07')
  assert.equal(formatLocalDateTime(at), '2026-12-17 09:05:07')
  assert.equal(formatLocalTime(0), '—')
  assert.equal(formatLocalTime(-5), '—')
  assert.equal(formatLocalTime(Number.NaN), '—')
  assert.equal(formatLocalDateTime(0), '—')
  assert.equal(formatLocalDateTime(undefined), '—')
})

test('relativeTimeParts buckets timestamps', () => {
  const now = 1_800_000_000_000
  assert.deepEqual(relativeTimeParts(now - 5_000, now), { kind: 'just-now', n: 0 })
  assert.deepEqual(relativeTimeParts(now - 120_000, now), { kind: 'minutes', n: 2 })
  assert.deepEqual(relativeTimeParts(now - 3 * 3_600_000, now), { kind: 'hours', n: 3 })
  assert.deepEqual(relativeTimeParts(now - 2 * 86_400_000, now), { kind: 'days', n: 2 })
  assert.deepEqual(relativeTimeParts(now + 10_000, now), { kind: 'just-now', n: 0 })
  assert.deepEqual(relativeTimeParts(0, now), { kind: 'unknown', n: 0 })
  assert.deepEqual(relativeTimeParts(null, now), { kind: 'unknown', n: 0 })
})

test('formatRelativeTime localizes through the supplied translator', () => {
  const now = 1_800_000_000_000
  const tr = (key: string, params?: Record<string, string | number>): string =>
    params ? `${key}:${params.n}` : key
  assert.equal(formatRelativeTime(now - 1_000, now, tr), 'relativeJustNow')
  assert.equal(formatRelativeTime(now - 5 * 60_000, now, tr), 'relativeMinutes:5')
  assert.equal(formatRelativeTime(now - 4 * 3_600_000, now, tr), 'relativeHours:4')
  assert.equal(formatRelativeTime(now - 6 * 86_400_000, now, tr), 'relativeDays:6')
  assert.equal(formatRelativeTime(null, now, tr), 'timeUnknown')
})

const LOGS: LogEntryView[] = [
  { id: '1', at: 1000, level: 'info', scope: 'worker', message: 'started' },
  { id: '2', at: 2000, level: 'warn', scope: 'pairing', message: 'retry' },
  { id: '3', at: 3000, level: 'error', scope: 'worker', message: 'failed' },
  { id: '4', at: 4000, level: 'info', scope: '', message: 'ready' }
]

test('filterLogEntries keeps order and filters by level', () => {
  assert.deepEqual(
    LOG_LEVEL_FILTERS,
    ['all', 'info', 'warn', 'error']
  )
  assert.deepEqual(
    filterLogEntries(LOGS, 'all').map((entry) => entry.id),
    ['1', '2', '3', '4']
  )
  assert.deepEqual(
    filterLogEntries(LOGS, 'info').map((entry) => entry.id),
    ['1', '4']
  )
  assert.deepEqual(
    filterLogEntries(LOGS, 'warn').map((entry) => entry.id),
    ['2']
  )
  assert.deepEqual(
    filterLogEntries(LOGS, 'error').map((entry) => entry.id),
    ['3']
  )
  const all = filterLogEntries(LOGS, 'all')
  assert.notEqual(all, LOGS)
})

test('formatLogsText renders one plain-text row per visible entry', () => {
  const text = formatLogsText(LOGS, (at) => `t${at}`)
  assert.equal(
    text,
    ['t1000 INFO [worker] started', 't2000 WARN [pairing] retry', 't3000 ERROR [worker] failed', 't4000 INFO ready'].join(
      '\n'
    )
  )
  assert.equal(formatLogsText([]), '')
})

const BINDINGS: SessionBindingView[] = [
  {
    key: 'k1',
    scope: 'dm',
    chatId: 'ou_chat_a',
    botName: 'Alpha Bot',
    chatName: 'Alice',
    orcaChatId: 'orca-1',
    orcaChatTitle: 'Alice Orca',
    status: 'open',
    updatedAt: 10,
    busy: false
  },
  {
    key: 'k2',
    scope: 'group',
    chatId: 'oc_group_a',
    botName: 'Beta Bot',
    chatName: 'Release Team',
    threadKey: 'omt_thread_1',
    orcaChatId: 'orca-2',
    status: 'closed',
    updatedAt: 20,
    busy: true
  },
  {
    key: 'k3',
    scope: 'topic',
    chatId: 'oc_topic_a',
    botName: 'Gamma Bot',
    chatName: 'Design Topic',
    orcaChatId: 'orca-3',
    orcaChatTitle: 'Design Orca',
    status: 'missing',
    updatedAt: 30,
    busy: false
  },
  {
    key: 'k4',
    scope: 'unknown',
    chatId: 'legacy-1',
    botName: '',
    orcaChatId: 'orca-4',
    status: 'unknown',
    updatedAt: 40,
    busy: false
  }
]

test('filterBindings searches across labels and filters by scope', () => {
  assert.deepEqual(
    BINDING_SCOPE_FILTERS,
    ['all', 'dm', 'group', 'topic']
  )
  assert.equal(filterBindings(BINDINGS, '', 'all').length, 4)
  assert.deepEqual(
    filterBindings(BINDINGS, '', 'dm').map((binding) => binding.key),
    ['k1']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, '', 'group').map((binding) => binding.key),
    ['k2']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, '', 'topic').map((binding) => binding.key),
    ['k3']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, '  RELEASE ', 'all').map((binding) => binding.key),
    ['k2']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, 'orca-3', 'all').map((binding) => binding.key),
    ['k3']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, 'omt_thread', 'group').map((binding) => binding.key),
    ['k2']
  )
  assert.deepEqual(
    filterBindings(BINDINGS, 'legacy', 'topic').map((binding) => binding.key),
    []
  )
  assert.equal(filterBindings(BINDINGS, 'zzz', 'all').length, 0)
})

test('countBindingsByScope counts every bucket and ignores unknown scope', () => {
  assert.deepEqual(countBindingsByScope(BINDINGS), {
    all: 4,
    dm: 1,
    group: 1,
    topic: 1
  })
  assert.deepEqual(countBindingsByScope([]), { all: 0, dm: 0, group: 0, topic: 0 })
})

test('countAllowlistIds trims, removes comments and de-duplicates', () => {
  assert.equal(countAllowlistIds(''), 0)
  assert.equal(countAllowlistIds(undefined), 0)
  assert.equal(countAllowlistIds(null), 0)
  assert.equal(countAllowlistIds('ou_a\nou_b\n# comment\n\n ou_a \n'), 2)
  assert.equal(countAllowlistIds(['ou_a', 'ou_b', 'ou_a', '  ', '']), 2)
  assert.equal(countAllowlistIds(['ou_a']), 1)
})

test('systemCaState reflects worker system CA fields', () => {
  assert.equal(systemCaState(undefined), 'unknown')
  assert.equal(systemCaState(null), 'unknown')
  assert.equal(systemCaState({ installed: true, system: 2, total: 5 }), 'ready')
  assert.equal(systemCaState({ installed: true, system: 0, total: 5 }), 'ready')
  assert.equal(systemCaState({ installed: true, system: 2, total: 0 }), 'not-ready')
  assert.equal(systemCaState({ installed: false, system: 2, total: 5 }), 'not-ready')
  assert.equal(systemCaState({ installed: true, system: -1, total: 5 }), 'not-ready')
})

test('trustSummary aggregates trust-strip facts', () => {
  const summary = trustSummary(
    { pendingItemsCount: 2.9 },
    { installed: true, system: 1, total: 3 },
    { dmAllowlist: ['ou_a', 'ou_b'], groupAllowlist: ['oc_a'] }
  )
  assert.deepEqual(summary, {
    caState: 'ready',
    caSystem: 1,
    caTotal: 3,
    dmCount: 2,
    groupCount: 1,
    pendingCount: 2
  })
  assert.deepEqual(trustSummary(undefined, undefined, undefined), {
    caState: 'unknown',
    caSystem: 0,
    caTotal: 0,
    dmCount: 0,
    groupCount: 0,
    pendingCount: 0
  })
  assert.equal(trustSummary({ pendingItemsCount: -3 }, null, null).pendingCount, 0)
  assert.equal(trustSummary({ pendingItemsCount: Number.NaN }, null, null).pendingCount, 0)
})

test('metricCount accepts non-negative finite numbers only', () => {
  assert.equal(metricCount(0), 0)
  assert.equal(metricCount(12.9), 12)
  assert.equal(metricCount(-1), undefined)
  assert.equal(metricCount(Number.NaN), undefined)
  assert.equal(metricCount(Number.POSITIVE_INFINITY), undefined)
  assert.equal(metricCount('12'), undefined)
  assert.equal(metricCount(undefined), undefined)
})

test('normalizeGroupOverrides parses valid entries and keeps the last duplicate', () => {
  assert.deepEqual(
    normalizeGroupOverrides(
      ['oc_aaa=10', 'oc_bbb=0 # inline', '# comment', 'bad', 'oc_=1', 'oc_ccc=x', 'oc_aaa=7'].join(
        '\n'
      )
    ),
    [
      { chatId: 'oc_bbb', count: 0 },
      { chatId: 'oc_aaa', count: 7 }
    ]
  )
  assert.deepEqual(normalizeGroupOverrides('oc_one=1\noc_two=2\noc_three=3', 2), [
    { chatId: 'oc_two', count: 2 },
    { chatId: 'oc_three', count: 3 }
  ])
  assert.deepEqual(normalizeGroupOverrides(''), [])
  assert.deepEqual(normalizeGroupOverrides('oc_bad-%=1'), [])
})
