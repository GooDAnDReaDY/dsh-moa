/**
 * DeepSeek Harness Mixture of Agents (MoA) — Closed-Loop Repair Mode (/moa --fix)
 *
 * Runs bounded MoA repair attempts against failing tests/CI output. Each
 * attempt generates candidates without promoting them, verifies them through
 * the trusted Test Gate, selects the smallest passing candidate diff, applies
 * it behind a pre-promotion checkpoint, and re-verifies the workspace. A
 * failed post-apply verification rolls the workspace back before the next
 * attempt. The loop stops on success, attempt/budget exhaustion or abort.
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { runMoAPipeline } from './pipeline/runner.js'
import { runCandidateTestGate } from './moa-test-gate.js'
import { resolveTestCommand } from './moa-sandbox.js'
import { runVerificationCommand, rollbackToTimeMachineSnapshot } from './moa-self-healing.js'
import { promoteCandidateWorkspace, readCandidateFiles } from './workspace/fs.js'
import { readBaseSnapshotFile, restoreBaseSnapshotFiles, buildCandidatePatch } from './workspace/hunk-workspace.js'
import { computeDiffHunks } from './pipeline/hunk-merge.js'
import { logger } from './logger.js'
import { recordOutcomeAsync } from './moa-outcomes.js'
import { classifyEloCategory } from './moa-elo.js'

const FAILURE_LINE_RE = /^(?:\s*(?:FAIL(?:ED)?\b|ERROR\b|Error:|AssertionError\b|Traceback \(most recent call last\)|panic:|npm ERR!|not ok\b|\d+\s+failing\b|exit code\s+\d+|FAILED\s+\S+))/m
const FAILURE_HINT_RE = /\b(?:AssertionError|Traceback|stack trace|exit code\s+\d+|expected .* (?:received|got)|npm ERR!|ECONNREFUSED|ENOTFOUND|SIGSEGV|SIGABRT|segfault|panic:)\b/i

export function looksLikeFailureEvidence(text) {
  if (typeof text !== 'string') return false
  const trimmed = text.trim()
  if (!trimmed) return false
  if (/[\n\r]/.test(trimmed) && trimmed.length >= 80) return true
  if (FAILURE_LINE_RE.test(trimmed)) return true
  if (FAILURE_HINT_RE.test(trimmed)) return true
  return trimmed.length >= 300 && /\b(?:error|failed|exception|assertion|failing)\b/i.test(trimmed)
}

function makeCodeFence(text) {
  let longest = 0
  for (const match of String(text || '').matchAll(/`+/g)) longest = Math.max(longest, match[0].length)
  return '`'.repeat(Math.max(3, longest + 1))
}

function clampAttempts(value, fallback = 2) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(1, Math.min(4, Math.round(n)))
}

function truncateText(text, max = 4000) {
  const str = String(text || '').trim()
  if (str.length <= max) return str
  return `${str.slice(0, max)}\n...[truncated ${str.length - max} chars]`
}

function formatAttemptOutcome(attempt) {
  const parts = [`### Attempt ${attempt.attempt}`]
  parts.push(`- Status: **${attempt.status}**`)
  if (attempt.target) parts.push(`- Selected target: \`${attempt.target}\``)
  if (Array.isArray(attempt.promotedFiles) && attempt.promotedFiles.length > 0) {
    parts.push(`- Files: ${attempt.promotedFiles.map((f) => `\`${f}\``).join(', ')}`)
  }
  if (attempt.rollback) parts.push(`- Rollback: ${attempt.rollback}`)
  if (attempt.error) parts.push(`- Detail: ${attempt.error}`)
  if (attempt.costUsd) parts.push(`- Cost: $${Number(attempt.costUsd).toFixed(5)}`)
  return parts.join('\n')
}

export function formatFixReportMarkdown(report) {
  const lines = []
  lines.push('## 🔧 MoA Closed-Loop Repair Report')
  lines.push('')
  lines.push(`- **Result**: ${report.ok ? '✅ Fixed and verified' : (report.noChanges ? 'ℹ️ No repair needed' : '❌ Repair did not converge')}`)
  lines.push(`- **Run**: \`${report.runId}\``)
  lines.push(`- **Test command**: \`${report.testCommand}\``)
  lines.push(`- **Attempts**: ${report.attemptsUsed}/${report.maxAttempts}`)
  lines.push(`- **Total cost**: $${Number(report.totalCostUsd || 0).toFixed(5)}`)
  if (report.budgetExhausted) lines.push('- **Stopped**: budget exhausted')
  if (report.aborted) lines.push('- **Stopped**: aborted')
  if (report.promotedFiles?.length) {
    lines.push(`- **Promoted files**: ${report.promotedFiles.map((f) => `\`${f}\``).join(', ')}`)
  }
  if (report.checkpoint) lines.push(`- **Checkpoint**: \`${report.checkpoint}\``)
  if (report.finalVerification) {
    lines.push(`- **Final verification**: ${report.finalVerification.passed ? 'PASS' : 'FAIL'}${typeof report.finalVerification.exitCode === 'number' ? ` (exit ${report.finalVerification.exitCode})` : ''}`)
  }
  if (report.note) {
    lines.push('')
    lines.push(report.note)
  }
  if (Array.isArray(report.attemptLog) && report.attemptLog.length > 0) {
    lines.push('')
    lines.push('### Attempts')
    for (const attempt of report.attemptLog) lines.push(formatAttemptOutcome(attempt))
  }
  if (report.residualFailure) {
    const fence = makeCodeFence(truncateText(report.residualFailure, 2000))
    lines.push('')
    lines.push('### Residual Failure Output')
    lines.push(fence)
    lines.push(truncateText(report.residualFailure, 2000))
    lines.push(fence)
  }
  return lines.join('\n')
}

async function recordFixAttemptOutcome({ runId, basePrompt, preset, passed, testGatePassed, costUsd, durationMs, candidateCount, slotCount, uniqueModels, winnerIndex, winnerModel, promotedCount, outcomeFilePath }) {
  try {
    await recordOutcomeAsync({
      runId,
      timestamp: new Date().toISOString(),
      prompt: basePrompt,
      category: classifyEloCategory(basePrompt),
      preset: preset?.name || 'default',
      passed: Boolean(passed),
      testGatePassed: typeof testGatePassed === 'boolean' ? testGatePassed : null,
      selfHealingPassed: null,
      testGateCount: candidateCount || 0,
      candidateCount: candidateCount || 0,
      slotCount: slotCount || 0,
      uniqueModels: uniqueModels || 0,
      costUsd: Number(costUsd) || 0,
      durationMs: Number(durationMs) || 0,
      source: 'fix',
      winnerIndex: winnerIndex || 0,
      winnerModel: winnerModel || 'none',
      promotedCount: promotedCount || 0,
      autoRoute: preset?.auto_route_reason || null,
    }, outcomeFilePath ? { filePath: outcomeFilePath } : {})
  } catch (err) {
    logger.debug('[dsh-moa:fix-loop] outcome record failed:', err?.message || err)
  }
}

async function resolveTrustedFixCommand(cwd, preset, options = {}) {
  const packageJsonPath = path.join(cwd, 'package.json')
  let packageJsonText = null
  try { packageJsonText = await fs.readFile(packageJsonPath, 'utf8') } catch { packageJsonText = null }
  const requested = options.testCommand
    || preset?.fix_test_command
    || preset?.test_command
    || preset?.self_healing_command
    || 'npm test'
  const resolved = resolveTestCommand({
    testCommand: requested,
    executionDir: cwd,
    packageJsonPath,
    packageJsonText,
  })
  if (!resolved) {
    throw new Error(`Cannot resolve test command "${requested}" from trusted workspace package.json; set preset.fix_test_command or fix package.json scripts.test`)
  }
  return { command: resolved, requested, packageJsonText, packageJsonPath }
}

async function measureCandidateDiff(cwd, runId, target) {
  try {
    const files = await readCandidateFiles(cwd, target, { runId })
    let changed = 0
    let fileCount = 0
    for (const file of files) {
      const base = await readBaseSnapshotFile(cwd, runId, file.relativePath)
      if (!base.available) return Number.MAX_SAFE_INTEGER
      const hunks = computeDiffHunks(base.content, file.content, { file: file.relativePath })
      for (const h of hunks) changed += (h.oldCount || 0) + (h.newCount || 0)
      if (hunks.length > 0) fileCount += 1
    }
    return changed * 1000 + fileCount
  } catch {
    return Number.MAX_SAFE_INTEGER
  }
}

async function collectPassingTarget(cwd, attemptRunId, pipelineResult, { testCommand, timeoutMs, maxOutputChars, execFn, signal, executionBackend = 'none', isolatedBackend = null, memoryLimitMb = 2048 }) {
  const passing = []
  const failures = []
  if (pipelineResult?.synthesisWritten) {
    const synthRes = await runCandidateTestGate({
      cwd,
      candidateIndex: 'curator-synthesis',
      testCommand,
      timeoutMs,
      maxOutputChars,
      execFn,
      runId: attemptRunId,
      signal,
      executionBackend,
      isolatedBackend,
      memoryLimitMb,
    })
    if (synthRes) {
      if (synthRes.passed === true) passing.push({ target: 'curator-synthesis', diffScore: await measureCandidateDiff(cwd, attemptRunId, 'curator-synthesis'), testResult: synthRes })
      else failures.push({ target: 'curator-synthesis', output: synthRes.output || synthRes.summary })
    }
  }
  for (const ref of Array.isArray(pipelineResult?.references) ? pipelineResult.references : []) {
    const idx = ref?.index
    if (!idx || !Array.isArray(ref.files) || ref.files.length === 0) continue
    const tr = ref.testResult
    if (tr?.passed === true && !tr.skipped && !tr.unsupported) {
      passing.push({ target: idx, diffScore: await measureCandidateDiff(cwd, attemptRunId, idx), testResult: tr })
    } else if (tr) {
      failures.push({ target: idx, output: tr.output || tr.summary })
    }
  }
  passing.sort((a, b) => a.diffScore - b.diffScore || String(a.target).localeCompare(String(b.target)))
  return { passing, failures }
}

async function verifyWorkspace(cwd, command, { packageJsonText, verifyFn, timeoutSec = 60, signal }) {
  if (typeof verifyFn === 'function') {
    const res = await verifyFn(cwd, command, { signal })
    return {
      passed: Boolean(res?.passed),
      exitCode: typeof res?.exitCode === 'number' ? res.exitCode : (res?.passed ? 0 : 1),
      output: String(res?.output || res?.stderr || res?.stdout || ''),
    }
  }
  const verifyOpts = { packageJsonText, timeoutSec }
  if (signal && typeof signal.addEventListener === 'function') verifyOpts.signal = signal
  return await runVerificationCommand(cwd, command, verifyOpts)
}

async function safeVerifyWorkspace(cwd, command, options) {
  try {
    return await verifyWorkspace(cwd, command, options)
  } catch (err) {
    return { passed: false, exitCode: 1, output: err?.message || String(err) }
  }
}

/**
 * Runs the /moa --fix closed repair loop.
 */
export async function runMoAFixLoop({
  userPrompt = '',
  failureOutput = '',
  preset = {},
  callLlm,
  cwd = process.cwd(),
  prices = {},
  historyFilePath = null,
  outcomeFilePath = null,
  runId: baseRunId = null,
  signal = null,
  onProgress = null,
  onStreamDelta = null,
  liveCanvas = null,
  webServerPort = null,
  timeMachineEngine = null,
  checkpointFn = null,
  rollbackFn = null,
  force = false,
  execFn = null,
  verifyFn = null,
  testCommand = null,
  maxAttempts = null,
  budgetUsd = null,
  isolatedBackend = null,
  ctx = null,
} = {}) {
  const started = Date.now()
  const runId = baseRunId || `fix-${Date.now()}`
  const attemptsLimit = clampAttempts(maxAttempts ?? preset?.fix_max_attempts ?? 2, 2)
  const maxBudgetUsd = Math.max(0, Number(budgetUsd ?? preset?.fix_budget_usd ?? 0) || 0)
  const attemptLog = []
  let totalCostUsd = 0
  let totalTokens = 0
  let lastAttemptRunId = runId
  let rollbackFailed = false
  const basePrompt = String(userPrompt || '').trim() || 'Repair the failing tests in this workspace.'

  const emitProgress = (text) => {
    if (typeof onProgress === 'function') onProgress(text)
  }

  const attemptOutcomeMeta = (pipelineResult) => {
    const refs = Array.isArray(pipelineResult?.references) ? pipelineResult.references : []
    const uniqueModels = new Set(refs.map((r) => `${r.provider || r.slot?.provider || ''}:${r.model || r.slot?.model || r.label || ''}`).filter((v) => v !== ':'))
    return {
      candidateCount: refs.length,
      slotCount: Array.isArray(preset?.reference_models) ? preset.reference_models.length : refs.length,
      uniqueModels: uniqueModels.size,
    }
  }

  let resolved
  try {
    resolved = await resolveTrustedFixCommand(cwd, preset, { testCommand })
  } catch (err) {
    const report = {
      ok: false, runId, attemptsUsed: 0, maxAttempts: attemptsLimit, testCommand: testCommand || preset?.fix_test_command || preset?.test_command || 'npm test',
      totalCostUsd: 0, attemptLog, promotedFiles: [], note: err?.message || String(err), error: err?.message || String(err), durationMs: Date.now() - started,
    }
    return { kind: 'failure', content: formatFixReportMarkdown(report), fixReport: report, runId, presetName: preset?.name || 'default', usage: { totalTokens: 0, totalCostUsd: 0 } }
  }
  const testCmd = resolved.command
  const timeoutMs = Math.max(1000, (Number(preset?.test_gate_timeout_sec) || 15) * 1000)
  const maxOutputChars = Number(preset?.test_gate_max_output_chars) || 2000
  let evidence = String(failureOutput || '').trim()
  if (!evidence && looksLikeFailureEvidence(userPrompt)) evidence = String(userPrompt).trim()

  if (!evidence) {
    emitProgress(`🔎 *MoA --fix: no failure log supplied; running baseline \`${testCmd}\`...*\n`)
    const baseline = await safeVerifyWorkspace(cwd, testCmd, { packageJsonText: resolved.packageJsonText, verifyFn, timeoutSec: 60, signal })
    if (baseline.passed) {
      const report = {
        ok: true, noChanges: true, runId, attemptsUsed: 0, maxAttempts: attemptsLimit, testCommand: testCmd,
        totalCostUsd: 0, attemptLog, promotedFiles: [], finalVerification: baseline,
        note: 'Baseline test command already passes; no repair was attempted.', durationMs: Date.now() - started,
      }
      return { kind: 'synthesis', content: formatFixReportMarkdown(report), fixReport: report, runId, presetName: preset?.name || 'default', promotedFiles: [], references: [], winningIndex: 0, winnerModel: 'none', usage: { totalTokens: 0, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0 }, durationMs: report.durationMs }
    }
    evidence = baseline.output || 'Baseline test command failed without captured output.'
  }

  let lastFailure = truncateText(evidence, 12000)
  let attemptsUsed = 0
  let aborted = false
  let budgetExhausted = false

  for (let attempt = 1; attempt <= attemptsLimit; attempt++) {
    if (signal?.aborted) { aborted = true; break }
    if (maxBudgetUsd > 0 && totalCostUsd >= maxBudgetUsd) { budgetExhausted = true; break }
    attemptsUsed = attempt
    emitProgress(`🔧 *MoA --fix attempt ${attempt}/${attemptsLimit}: generating repair candidate...*\n`)
    const attemptRunId = attempt === 1 ? runId : `${runId}-fix${attempt}`
    lastAttemptRunId = attemptRunId
    const failureFence = makeCodeFence(lastFailure)
    const attemptPrompt = [
      basePrompt,
      '',
      'Failures to repair (from tests/CI/lint):',
      failureFence,
      lastFailure,
      failureFence,
      '',
      'Repair rules:',
      '- Return complete corrected file contents in markdown code fences with a path header, e.g. ```js file="src/app.js".',
      '- Make the smallest change that fixes the failures. Do not delete, skip or weaken tests or assertions.',
      '- Preserve unrelated behavior and existing public interfaces.',
    ].join('\n')

    const fixPreset = {
      ...preset,
      name: preset?.name || 'default',
      ask_clarifying_questions: false,
      self_healing_enabled: false,
      test_gate_enabled: true,
      test_command: testCmd,
      fix_mode: true,
      early_exit_consensus_enabled: false,
      embedding_clustering_enabled: false,
      embeddingClusteringEnabled: false,
    }

    let pipelineResult = null
    let pipelineError = null
    try {
      pipelineResult = await runMoAPipeline({
        userPrompt: attemptPrompt,
        messages: [],
        preset: fixPreset,
        callLlm,
        cwd,
        prices,
        onProgress: emitProgress,
        onStreamDelta,
        historyFilePath,
        outcomeFilePath,
        liveCanvas,
        webServerPort,
        timeMachineEngine,
        signal,
        testGateEnabled: true,
        testCommand: testCmd,
        execFn,
        isolatedBackend,
        runId: attemptRunId,
        deferPromotion: true,
        checkpoint: false,
        force: false,
        ctx,
      })
      if (pipelineResult?.error) pipelineError = pipelineResult.error
    } catch (err) {
      pipelineError = err
    }

    const attemptCost = Number(pipelineResult?.usage?.totalCostUsd) || 0
    const attemptTokens = Number(pipelineResult?.usage?.totalTokens) || 0
    totalCostUsd += attemptCost
    totalTokens += attemptTokens
    if (pipelineError) {
      const errText = pipelineError?.message || String(pipelineError)
      attemptLog.push({ attempt, runId: attemptRunId, status: 'pipeline_error', error: errText, costUsd: attemptCost })
      await recordFixAttemptOutcome({
        runId: attemptRunId, basePrompt, preset, passed: false, testGatePassed: null,
        costUsd: attemptCost, durationMs: Date.now() - started,
        ...attemptOutcomeMeta(pipelineResult), outcomeFilePath,
      })
      lastFailure = `Previous repair attempt failed before producing a candidate: ${errText}`
      if (maxBudgetUsd > 0 && totalCostUsd >= maxBudgetUsd) { budgetExhausted = true; break }
      continue
    }

    if (signal?.aborted) { aborted = true; attemptLog.push({ attempt, runId: attemptRunId, status: 'aborted', costUsd: attemptCost }); break }

    if (pipelineResult?.deferredPromotion) {
      // Deferred mode deliberately leaves candidate/synthesis workspaces on disk for inspection/retry(#405).
    }

    const { passing, failures } = await collectPassingTarget(cwd, attemptRunId, pipelineResult, {
      testCommand: testCmd,
      timeoutMs,
      maxOutputChars,
      execFn,
      signal,
      executionBackend: preset?.isolated_execution_backend || 'none',
      isolatedBackend,
      memoryLimitMb: preset?.isolated_memory_mb ?? 2048,
    })

    if (passing.length === 0) {
      const failureText = failures.slice(0, 3).map((f) => `Candidate ${f.target}:\n${truncateText(f.output, 1500)}`).join('\n\n')
      const summary = failureText || 'Test Gate did not find a passing candidate with generated files.'
      attemptLog.push({ attempt, runId: attemptRunId, status: 'no_passing_candidate', error: truncateText(summary, 300), costUsd: attemptCost })
      await recordFixAttemptOutcome({
        runId: attemptRunId, basePrompt, preset, passed: false, testGatePassed: false,
        costUsd: attemptCost, durationMs: Date.now() - started,
        ...attemptOutcomeMeta(pipelineResult), outcomeFilePath,
      })
      lastFailure = truncateText(`Previous attempt generated candidates but none passed Test Gate:\n${summary}`, 10000)
      emitProgress(`❌ *MoA --fix attempt ${attempt}/${attemptsLimit}: no passing candidate.*\n`)
      if (maxBudgetUsd > 0 && totalCostUsd >= maxBudgetUsd) { budgetExhausted = true; break }
      continue
    }

    const chosen = passing[0]
    const chosenPatch = await buildCandidatePatch(cwd, attemptRunId, chosen.target).catch(() => '')
    let promotedFiles = []
    let checkpoint = null
    try {
      promotedFiles = await promoteCandidateWorkspace(cwd, chosen.target, {
        runId: attemptRunId,
        keepMoa: true,
        checkpoint: true,
        checkpointFn,
        timeMachineEngine,
        webServerPort,
        force: Boolean(force),
      })
      checkpoint = promotedFiles?.checkpoint || null
    } catch (promoteErr) {
      attemptLog.push({ attempt, runId: attemptRunId, status: 'promotion_failed', target: String(chosen.target), error: promoteErr?.message || String(promoteErr), costUsd: attemptCost })
      await recordFixAttemptOutcome({
        runId: attemptRunId, basePrompt, preset, passed: false, testGatePassed: true,
        costUsd: attemptCost, durationMs: Date.now() - started,
        ...attemptOutcomeMeta(pipelineResult),
        winnerIndex: typeof chosen.target === 'number' ? chosen.target : 0,
        winnerModel: chosen.testResult?.label || String(chosen.target), outcomeFilePath,
      })
      lastFailure = truncateText(`Previous repair patch could not be promoted safely: ${promoteErr?.message || promoteErr}`, 4000)
      continue
    }

    emitProgress(`🧪 *MoA --fix attempt ${attempt}/${attemptsLimit}: verifying promoted repair...*\n`)
    const finalVerification = await safeVerifyWorkspace(cwd, testCmd, {
      packageJsonText: resolved.packageJsonText,
      verifyFn,
      timeoutSec: 60,
      signal,
    })

    if (finalVerification.passed) {
      const promotedList = Array.from(promotedFiles)
      attemptLog.push({ attempt, runId: attemptRunId, status: 'passed', target: String(chosen.target), promotedFiles: promotedList, costUsd: attemptCost })
      await recordFixAttemptOutcome({
        runId: attemptRunId, basePrompt, preset, passed: true, testGatePassed: true,
        costUsd: attemptCost, durationMs: Date.now() - started,
        ...attemptOutcomeMeta(pipelineResult),
        winnerIndex: typeof chosen.target === 'number' ? chosen.target : 0,
        winnerModel: chosen.testResult?.label || (typeof chosen.target === 'number' ? `Candidate ${chosen.target}` : 'curator-synthesis'),
        promotedCount: promotedList.length, outcomeFilePath,
      })
      const report = {
        ok: true,
        runId: attemptRunId,
        baseRunId: runId,
        attemptsUsed,
        maxAttempts: attemptsLimit,
        testCommand: testCmd,
        totalCostUsd,
        totalTokens,
        attemptLog,
        winnerIndex: typeof chosen.target === 'number' ? chosen.target : 0,
        winnerModel: chosen.testResult?.label || (typeof chosen.target === 'number'
          ? (pipelineResult?.references?.find((r) => r.index === chosen.target)?.label || `Candidate ${chosen.target}`)
          : 'curator-synthesis'),
        promotedFiles: promotedList,
        checkpoint,
        finalVerification,
        patch: chosenPatch,
        durationMs: Date.now() - started,
      }
      return {
        kind: 'synthesis',
        content: formatFixReportMarkdown(report),
        fixReport: report,
        runId: attemptRunId,
        baseRunId: runId,
        presetName: preset?.name || 'default',
        references: pipelineResult?.references || [],
        winningIndex: report.winnerIndex,
        winnerModel: report.winnerModel,
        promotedFiles: promotedList,
        patch: chosenPatch,
        usage: { ...(pipelineResult?.usage || {}), totalCostUsd, totalTokens },
        durationMs: report.durationMs,
      }
    }

    // Post-apply verification failed: roll back before trying another attempt.
    let rollback = await rollbackToTimeMachineSnapshot(cwd, checkpoint, {
      timeMachineEngine,
      webServerPort,
      rollbackFn,
      timeoutMs: 5000,
    }).catch(() => ({ rolledBack: false, snapshotId: null }))
    let rollbackNote = rollback?.rolledBack ? 'time-machine snapshot restored' : ''
    if (!rollback?.rolledBack) {
      const restored = await restoreBaseSnapshotFiles(cwd, attemptRunId, promotedFiles).catch((err) => ({ restored: [], error: err?.message || String(err) }))
      if (restored.restored?.length > 0) {
        rollback = { rolledBack: true, snapshotId: null }
        rollbackNote = 'base snapshot restored'
      } else {
        rollbackNote = `rollback failed${restored.error ? `: ${restored.error}` : ''}`
        rollbackFailed = true
      }
    } else {
      rollbackFailed = false
    }
    attemptLog.push({
      attempt,
      runId: attemptRunId,
      status: rollback?.rolledBack ? 'verification_failed_rolled_back' : 'verification_failed_rollback_failed',
      target: String(chosen.target),
      promotedFiles: rollback?.rolledBack ? [] : promotedFiles,
      rollback: rollbackNote,
      costUsd: attemptCost,
      error: truncateText(finalVerification.output || finalVerification.error || 'post-apply verification failed', 500),
    })
    await recordFixAttemptOutcome({
      runId: attemptRunId, basePrompt, preset, passed: false, testGatePassed: true,
      costUsd: attemptCost, durationMs: Date.now() - started,
      ...attemptOutcomeMeta(pipelineResult),
      winnerIndex: typeof chosen.target === 'number' ? chosen.target : 0,
      winnerModel: chosen.testResult?.label || String(chosen.target),
      promotedCount: 0, outcomeFilePath,
    })
    lastFailure = truncateText(`Previous repair was applied and failed the verification command:\n${finalVerification.output || 'exit code ' + finalVerification.exitCode}`, 8000)
    emitProgress(rollback?.rolledBack
      ? `↩️ *MoA --fix attempt ${attempt}/${attemptsLimit}: verification failed; workspace rolled back.*\n`
      : `⚠️ *MoA --fix attempt ${attempt}/${attemptsLimit}: verification failed and rollback was unavailable; stopping.*\n`)
    if (!rollback?.rolledBack) break
    if (maxBudgetUsd > 0 && totalCostUsd >= maxBudgetUsd) { budgetExhausted = true; break }
  }

  const report = {
    ok: false,
    runId: lastAttemptRunId,
    baseRunId: runId,
    attemptsUsed,
    maxAttempts: attemptsLimit,
    testCommand: testCmd,
    totalCostUsd,
    totalTokens,
    attemptLog,
    promotedFiles: [],
    budgetExhausted,
    aborted,
    rollbackFailed,
    residualFailure: truncateText(lastFailure, 2000),
    note: aborted
      ? 'Repair was aborted before completion.'
      : (rollbackFailed
          ? 'Post-apply verification failed and rollback was unavailable; workspace may contain unverified changes.'
          : (budgetExhausted ? 'Repair stopped because the configured budget was exhausted.' : 'No verified repair was promoted after the bounded attempts.')),
    durationMs: Date.now() - started,
  }
  return {
    kind: 'failure',
    content: formatFixReportMarkdown(report),
    fixReport: report,
    runId: lastAttemptRunId,
    baseRunId: runId,
    presetName: preset?.name || 'default',
    references: [],
    winningIndex: 0,
    winnerModel: 'none',
    promotedFiles: [],
    usage: { totalTokens, totalCostUsd, totalInputTokens: 0, totalOutputTokens: totalTokens },
    durationMs: report.durationMs,
  }
}
