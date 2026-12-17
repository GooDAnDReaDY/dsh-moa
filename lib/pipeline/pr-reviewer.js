/**
 * Pull Request & Webhook Consensus Reviewer Bot Mode (#311, #349)
 *
 * Autonomous multi-model review for Pull Requests via Gitea/GitHub webhooks or CLI.
 * Evaluates PR diffs through an ensemble of 3 specialized reviewers (Architecture,
 * Security, Performance), synthesizes unified constructive feedback, and automatically
 * posts the verdict and line-specific review comments to Gitea.
 */

import { logger } from '../logger.js'
import { emitEvent, MOA_EVENTS } from '../events.js'
import crypto from 'node:crypto'

/**
 * Validates Gitea / GitHub HMAC-SHA256 webhook signature (fail-closed, #349).
 * @param {string} payload
 * @param {string} signature
 * @param {string} secret
 * @returns {boolean}
 */
export function verifyWebhookSignature(payload = '', signature = '', secret = '') {
  if (!secret || typeof secret !== 'string' || secret.trim().length === 0) return false
  if (!signature) return false

  try {
    const expected = `sha256=${crypto.createHmac('sha256', secret).update(payload).digest('hex')}`
    const sigBuf = Buffer.from(signature)
    const expBuf = Buffer.from(expected)
    if (sigBuf.length !== expBuf.length) return false
    return crypto.timingSafeEqual(sigBuf, expBuf)
  } catch {
    return false
  }
}

/**
 * Parses raw unified diff string into changed files and statistics.
 * @param {string} rawDiff
 * @returns {{ files: Array<object>, totalAdditions: number, totalDeletions: number }}
 */
export function parseDiffSummary(rawDiff = '') {
  if (typeof rawDiff !== 'string') return { files: [], totalAdditions: 0, totalDeletions: 0 }

  const files = []
  let currentFile = null
  let totalAdditions = 0
  let totalDeletions = 0

  const lines = rawDiff.split('\n')
  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      if (currentFile) files.push(currentFile)
      const parts = line.split(' ')
      const filePath = parts[3] ? parts[3].replace(/^[ab]\//, '') : 'unknown'
      currentFile = { filePath, additions: 0, deletions: 0, hunks: [] }
    } else if (line.startsWith('@@') && currentFile) {
      currentFile.hunks.push(line)
    } else if (line.startsWith('+') && !line.startsWith('+++') && currentFile) {
      currentFile.additions++
      totalAdditions++
    } else if (line.startsWith('-') && !line.startsWith('---') && currentFile) {
      currentFile.deletions++
      totalDeletions++
    }
  }

  if (currentFile) files.push(currentFile)
  return { files, totalAdditions, totalDeletions }
}

/**
 * Resolves configured reviewer and judge slots. No implicit/fake provider or
 * model ids are substituted: an unconfigured preset fails closed (#405).
 */
export function resolvePrReviewSlots(preset = {}) {
  const refs = (Array.isArray(preset?.reference_models) ? preset.reference_models : [])
    .filter((slot) => slot && typeof slot.provider === 'string' && slot.provider.trim() && typeof slot.model === 'string' && slot.model.trim())
  const aggregator = preset?.aggregator && preset.aggregator.provider && preset.aggregator.model
    ? preset.aggregator
    : null
  if (refs.length === 0 && !aggregator) return null
  const reviewers = refs.length > 0
    ? [refs[0], refs[1] || refs[0], refs[2] || refs[refs.length - 1] || refs[0]]
    : [aggregator, aggregator, aggregator]
  return { reviewers, judge: aggregator || refs[0] }
}

/**
 * Generates synthesized PR review verdict and comments using MoA arbitration.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function runPrConsensusReview({
  prDiff = '',
  prTitle = 'Pull Request',
  prNumber = 1,
  preset = {},
  callLlm,
  strictBlocking = false,
  signal = null,
  ctx = null,
  runId = 'pr-review',
  timeoutMs = 60000,
}) {
  if (typeof callLlm !== 'function') throw new Error('PR review requires an LLM caller')
  const slots = resolvePrReviewSlots(preset)
  if (!slots) throw new Error('PR review bot has no configured reviewer/aggregator models in the active preset')
  const diffSummary = parseDiffSummary(prDiff)
  const truncatedDiff = prDiff.slice(0, 15000)

  // 1. Perspective 1: Architecture Review
  const archPrompt = `You are a Systems Architect reviewing this Pull Request diff:
Title: ${prTitle}
Files Changed: ${diffSummary.files.map((f) => f.filePath).join(', ')}
Diff:
${truncatedDiff}

Evaluate architectural coherence, public API breakage, and modularity. List any architectural risks.`

  // 2. Perspective 2: Security Review
  const secPrompt = `You are a Senior Security Auditor reviewing this Pull Request diff:
Title: ${prTitle}
Diff:
${truncatedDiff}

Scan specifically for: SQLi, XSS, ReDoS, unsafe eval/exec, path traversal, hardcoded secrets, or missing auth boundaries. List all vulnerabilities.`

  // 3. Perspective 3: Performance & Quality
  const perfPrompt = `You are a High-Performance Engineer reviewing this Pull Request diff:
Title: ${prTitle}
Diff:
${truncatedDiff}

Scan for: N+1 queries, unindexed lookups, memory leaks, unneeded allocations, and bloated dependencies. List performance issues.`

  const reviewerPromises = [
    callLlm({ provider: slots.reviewers[0].provider, model: slots.reviewers[0].model, messages: [{ role: 'user', content: archPrompt }], temperature: 0.3, maxTokens: 1024, signal, timeoutMs }),
    callLlm({ provider: slots.reviewers[1].provider, model: slots.reviewers[1].model, messages: [{ role: 'user', content: secPrompt }], temperature: 0.1, maxTokens: 1024, signal, timeoutMs }),
    callLlm({ provider: slots.reviewers[2].provider, model: slots.reviewers[2].model, messages: [{ role: 'user', content: perfPrompt }], temperature: 0.3, maxTokens: 1024, signal, timeoutMs }),
  ]

  const [archRes, secRes, perfRes] = await Promise.all(reviewerPromises)
  const archText = typeof archRes === 'string' ? archRes : (archRes?.content || archRes?.text || '')
  const secText = typeof secRes === 'string' ? secRes : (secRes?.content || secRes?.text || '')
  const perfText = typeof perfRes === 'string' ? perfRes : (perfRes?.content || perfRes?.text || '')

  // 4. Judge Arbitration & Synthesis
  const judgePrompt = `You are the Lead Maintainer and Judge reviewing an autonomous multi-model consilium review for PR #${prNumber}: "${prTitle}".
Here are the findings from the 3 specialized reviewers:

[Systems Architecture Review]:
${archText || 'No issues found.'}

[Security Auditor Review]:
${secText || 'No issues found.'}

[Performance Review]:
${perfText || 'No issues found.'}

Task:
1. De-duplicate all observations. Filter out trivial pedantic nits.
2. Determine the authoritative review verdict:
   VERDICT: <APPROVED | REQUEST_CHANGES | COMMENT>
   (Mark REQUEST_CHANGES if any high-severity security vulnerabilities or breaking architecture flaws exist).
3. Provide a structured review report:
   ### 📋 PR Review Verdict & Executive Summary
   ### 🚨 Critical Blockers (if any)
   ### 💡 Actionable Improvement Suggestions
   ### 🔍 Security & Performance Audit Status`

  const judgeRes = await callLlm({
    provider: slots.judge.provider,
    model: slots.judge.model,
    messages: [{ role: 'user', content: judgePrompt }],
    temperature: 0.2,
    maxTokens: 2048,
    signal,
    timeoutMs,
  })

  const synthesizedText = typeof judgeRes === 'string' ? judgeRes : (judgeRes?.content || judgeRes?.text || '')
  const isBlocking = /VERDICT:\s*REQUEST_CHANGES/i.test(synthesizedText) || (strictBlocking && /BLOCKER/i.test(synthesizedText))
  const verdict = isBlocking ? 'REQUEST_CHANGES' : /VERDICT:\s*APPROVED/i.test(synthesizedText) ? 'APPROVED' : 'COMMENT'

  const reviewReport = {
    prNumber,
    prTitle,
    verdict,
    isBlocking,
    diffSummary,
    synthesizedReport: synthesizedText,
    reviewerFindings: {
      architecture: archText,
      security: secText,
      performance: perfText,
    },
  }

  emitEvent(ctx, MOA_EVENTS.PR_REVIEW_COMPLETE, {
    runId,
    prNumber,
    verdict,
    isBlocking,
    filesCount: diffSummary.files.length,
  })

  return reviewReport
}

/**
 * Posts review comment to Gitea PR via REST API.
 * @param {object} params
 * @returns {Promise<boolean>}
 */
export async function postReviewToGitea({
  giteaUrl,
  giteaToken,
  repoOwner,
  repoName,
  prNumber,
  reviewReport,
  fetchFn = fetch,
}) {
  // #394: every target comes from the caller. Hardcoding our own host, owner and
  // repository turned a misconfigured bot into a review posted to the wrong repo.
  if (!giteaUrl || !repoOwner || !repoName || prNumber === undefined || prNumber === null || !reviewReport) {
    logger.warn('[dsh-moa] Gitea PR review comment skipped: giteaUrl, repoOwner, repoName and prNumber are required (configure pr_review_gitea_url)')
    return false
  }
  if (!giteaToken) {
    logger.warn('[dsh-moa] Gitea PR review comment skipped: no giteaToken provided')
    return false
  }

  const endpoint = `${giteaUrl}/api/v1/repos/${repoOwner}/${repoName}/issues/${prNumber}/comments`
  const body = `## 🤖 MoA Autonomous Consensus Review (PR #${prNumber})\n\n**Verdict**: \`${reviewReport.verdict}\`\n\n${reviewReport.synthesizedReport}`

  try {
    const timeoutSignal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(10000) : undefined
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `token ${giteaToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body }),
      ...(timeoutSignal ? { signal: timeoutSignal } : {}),
      redirect: 'error',
    })
    return res.ok
  } catch (err) {
    logger.warn(`[dsh-moa] Failed to post PR review comment to Gitea #${prNumber}:`, err?.message || err)
    return false
  }
}
