import test from 'node:test'
import assert from 'node:assert/strict'
import semver from 'semver'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('engines.dsh admits 0.3.0-rc.1 under default semver (install gate)', () => {
  assert.equal(semver.satisfies('0.3.0-rc.1', pkg.engines.dsh), true, pkg.engines.dsh)
})

test('every DSH peer admits 0.3.0-rc.1 under default semver', () => {
  for (const [name, range] of Object.entries(pkg.peerDependencies || {})) {
    if (!name.startsWith('@deepseek-ai/dsh-')) continue
    assert.equal(semver.satisfies('0.3.0-rc.1', range), true, `${name}: ${range}`)
  }
})
