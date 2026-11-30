import test from 'node:test'
import assert from 'node:assert/strict'

import { getReadRejectionStatus, cookieNameForAuthority, hasClientCredentials } from '../lib/access.js'
import { postReviewToGitea } from '../lib/pipeline/pr-reviewer.js'

test('#394: postReviewToGitea refuses to guess the target repository', async () => {
  let called = false
  const ok = await postReviewToGitea({
    giteaToken: 'token',
    reviewReport: { verdict: 'approve', synthesizedReport: 'ok' },
    fetchFn: async () => { called = true; return { ok: true, json: async () => ({}) } },
  })
  assert.equal(ok, false, 'missing giteaUrl/repoOwner/repoName/prNumber must skip the call')
  assert.equal(called, false, 'no request may be sent without an explicit target')
})

test('#394: an explicit target is used verbatim', async () => {
  let url = ''
  await postReviewToGitea({
    giteaUrl: 'https://gitea.example',
    giteaToken: 'token',
    repoOwner: 'acme',
    repoName: 'project',
    prNumber: 42,
    reviewReport: { verdict: 'approve', synthesizedReport: 'ok' },
    fetchFn: async (target) => { url = target; return { ok: true, json: async () => ({}) } },
  })
  assert.equal(url, 'https://gitea.example/api/v1/repos/acme/project/issues/42/comments')
})

test('#396: the production gate uses hasClientCredentials for forwarded traffic', () => {
  const loopbackCookie = cookieNameForAuthority('127.0.0.1:3080') + '=v1.loopback.sig'
  const base = {
    headers: {
      host: '127.0.0.1:3080',
      origin: 'http://127.0.0.1:3080',
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '203.0.113.5',
      cookie: loopbackCookie,
    },
    socket: { remoteAddress: '127.0.0.1' },
  }

  assert.equal(getReadRejectionStatus(base, null), 401, 'a loopback-minted cookie alone is not an identity')
  assert.equal(hasClientCredentials(base), false)

  const authenticated = { ...base, headers: { ...base.headers, cookie: `${loopbackCookie}; dsh_auth_session=s1` } }
  assert.equal(hasClientCredentials(authenticated), true)
  assert.equal(getReadRejectionStatus(authenticated, null), undefined)
})
