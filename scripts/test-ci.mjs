#!/usr/bin/env node
// Runs the unit tests that do not need Orca's test host on any machine.
//
// The hosted CI runner has no Orca CLI, so tests that import `orca/testing`
// stay in the local `npm test` gate. Every other test under test/ is found
// automatically, so adding a new suite is enough to get it into `ci-test` --
// there is no file list to keep in sync. Pass --list to print the selection.
import { readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const testDir = join(root, 'test')

// These mount the Orca test host, which only exists where the Orca CLI is
// installed. Any *other* test that imports `orca/testing` is a mistake: it
// would fail in CI, so fail here with a clear message instead.
const ORCA_HOST_TESTS = new Set(['panel.test.tsx', 'worker.test.ts'])

const names = readdirSync(testDir)
  .filter((name) => /\.test\.tsx?$/.test(name) && !ORCA_HOST_TESTS.has(name))
  .sort()

for (const name of names) {
  if (readFileSync(join(testDir, name), 'utf8').includes('orca/testing')) {
    console.error(`test-ci: ${name} imports orca/testing; add it to ORCA_HOST_TESTS`)
    process.exit(1)
  }
}

const files = names.map((name) => relative(root, join(testDir, name)))

if (files.length === 0) {
  console.error('test-ci: no Orca-host-free tests found under test/')
  process.exit(1)
}

if (process.argv.includes('--list')) {
  console.log(files.join('\n'))
  process.exit(0)
}

const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], {
  cwd: root,
  stdio: 'inherit'
})
process.exit(result.status ?? 1)
