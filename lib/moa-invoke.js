/**
 * DeepSeek Harness Mixture of Agents (MoA) — Structured Invocation Contract
 *
 * Shared by the Cordis `moa_run` tool, the headless POST /dsh-moa/tool/run
 * endpoint and programmatic CI/agent callers. Enforces fail-closed config,
 * workspace containment, budget/test-gate policies and returns one stable
 * JSON shape (answer, winner, promoted files, diff, gate outcomes, cost,
 * runId) for consensus and closed-loop repair modes.
 */

import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { isAllowedWorkspace } from './access.js'
import { isTestEnvironment } from './history.js'
import { estimateTaskComplexity, resolveAutoProfile } from './moa-router.js'
import { resolveOutcomeAwareAutoProfile } from './moa-outcomes.js'
import { runMoAPipeline } from './pipeline/runner.js'
import { runMoAFixLoop } from './moa-fix-loop.js'

function invokeError(message, status = 400) {
  const err = new Error(message)
  err.status = status
  return err
}

function safeReflectGet(ctx, key) {
  try {
    if (ctx?.reflect?.get) return ctx.reflect.get(key, false)
  } catch {
    // optional host value unavailable
    void 0
  }
  try {
    if (typeof ctx?.get === 'function') return ctx.get(key)
  } catch {
    // strict Cordis context refuses get for a service not injected
    void 0
  }
  return undefined
}

export function resolveInvokeDefaultWorkspace(cfg = {}, deps = {}) {
  return deps.workspaceRoot
    || safeReflectGet(deps.ctx, 'baseDir')
    || safeReflectGet(deps.ctx, 'workspaceDir')
    || process.cwd()
}

export function resolveInvokeAllowedRoots(cfg = {}, deps = {}) {
  const configuredAllowed = Array.isArray(cfg.allowed_workspaces)
    ? cfg.allowed_workspaces
    : (cfg.allowed_workspaces ? [cfg.allowed_workspaces] : [])
  return [
    resolveInvokeDefaultWorkspace(cfg, deps),
    deps.workspaceRoot,
    safeReflectGet(deps.ctx, 'baseDir'),
    safeReflectGet(deps.ctx, 'workspaceDir'),
    process.cwd(),
    cfg.workspace_root,
    ...configuredAllowed,
    ...(isTestEnvironment() ? [os.tmpdir()] : []),
  ].filter(Boolean)
}

function normalizeBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function normalizeFixAttempts(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return undefined
  return Math.max(1, Math.min(4, Math.round(n)))
}

/**
 * Validates raw invocation arguments and resolves the target workspace.
 * Throws structured errors with an HTTP-like status; auth/containment errors
 * fail closed before any pipeline or filesystem write starts.
 */
export function validateInvokeArgs(raw = {}, cfg = {}, deps = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw invokeError('Invocation payload must be a JSON object', 400)
  }
  const fix = normalizeBool(raw.fix, false)
  const apply = normalizeBool(raw.apply, true)
  const prompt = typeof raw.prompt === 'string' ? raw.prompt : ''
  const failureOutput = typeof raw.failureOutput === 'string' ? raw.failureOutput : ''
  if (!prompt.trim() && !failureOutput.trim() && !fix) {
    throw invokeError('prompt is required', 400)
  }
  if (prompt.length > 250_000 || failureOutput.length > 250_000) {
    throw invokeError('prompt/failureOutput exceeds the 250000 character limit', 400)
  }
  if (cfg?.enabled === false) {
    throw invokeError('MoA is disabled in settings', 403)
  }
  if (raw.preset !== undefined && typeof raw.preset !== 'string') {
    throw invokeError('preset must be a string', 400)
  }
  if (raw.cwd !== undefined && typeof raw.cwd !== 'string') {
    throw invokeError('cwd must be a string', 400)
  }
  const allowedRoots = resolveInvokeAllowedRoots(cfg, deps)
  const defaultWorkspace = resolveInvokeDefaultWorkspace(cfg, deps)
  const targetCwd = raw.cwd ? path.resolve(raw.cwd) : path.resolve(defaultWorkspace)
  if (raw.cwd && !isAllowedWorkspace(targetCwd, allowedRoots)) {
    throw invokeError('Forbidden: cwd escapes allowed workspace boundary', 403)
  }
  if (!raw.cwd && !isAllowedWorkspace(targetCwd, allowedRoots)) {
    throw invokeError('Forbidden: default workspace is outside allowed workspace boundary', 403)
  }
  if (fix && apply === false) {
    throw invokeError('fix mode applies verified repairs; apply=false is not supported with fix', 400)
  }
  const presetName = typeof raw.preset === 'string' && raw.preset.trim() ? raw.preset.trim() : null
  if (raw.testCommand !== undefined && raw.testCommand !== null && String(raw.testCommand).trim() !== '') {
    throw invokeError('testCommand is not accepted from tool/API callers; configure preset.fix_test_command or preset.test_command', 400)
  }
  return {
    prompt,
    failureOutput,
    fix,
    apply,
    presetName,
    cwd: targetCwd,
    maxFixAttempts: normalizeFixAttempts(raw.maxFixAttempts),
  }
}

function resolveTargetPreset(cfg, presetName, prompt, deps = {}) {
  const presets = Array.isArray(cfg.presets) ? cfg.presets : []
  const requested = presetName || cfg.default_preset || 'default'
  let preset = presets.find((p) => p && (p.name === requested || p.id === requested))
  if (!preset) {
    throw invokeError(`Unknown preset "${requested}"`, 400)
  }
  if (preset.name === 'auto') {
    const promptText = prompt || 'Fix failing tests and CI errors in this workspace.'
    const complexity = estimateTaskComplexity(promptText)
    const outcomeChoice = resolveOutcomeAwareAutoProfile({
      prompt: promptText,
      presets,
      autoPreset: preset,
      complexity,
      enabled: preset.outcome_autopilot_enabled !== false,
      minSamples: preset.outcome_autopilot_min_samples ?? 3,
      outcomeFilePath: deps.outcomeFilePath || null,
    })
    const effective = outcomeChoice.preset || resolveAutoProfile(complexity, presets, preset)
    preset = {
      ...effective,
      auto_route_score: complexity.score,
      auto_route_signals: complexity.signals,
      auto_route_reason: outcomeChoice.reason,
      auto_route_explanation: outcomeChoice.explanation,
      auto_route_category: outcomeChoice.category,
      auto_route_samples: outcomeChoice.sampleCount || 0,
    }
  }
  return preset
}

function toJsonSafe(value) {
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return null
  }
}

export function buildStructuredMoaResult(result = {}, { fix = false, preset = {}, runId = null, apply = true } = {}) {
  const fixReport = result?.fixReport || null
  const errorValue = result?.error
    ? (result.error?.message || String(result.error))
    : (fixReport && fixReport.ok === false && !fixReport.noChanges ? (fixReport.note || 'Repair did not converge') : null)
  const ok = !errorValue && (fixReport ? fixReport.ok !== false || fixReport.noChanges === true : true)
  const promotedFiles = Array.isArray(result?.promotedFiles)
    ? result.promotedFiles.filter((f) => typeof f === 'string')
    : []
  const references = Array.isArray(result?.references) ? result.references : []
  const testGate = references.map((ref) => ({
    candidateIndex: typeof ref?.index === 'number' ? ref.index : 0,
    model: String(ref?.label || ref?.model || ''),
    passed: typeof ref?.testResult?.passed === 'boolean' ? ref.testResult.passed : null,
    skipped: Boolean(ref?.testResult?.skipped),
    unsupported: Boolean(ref?.testResult?.unsupported),
    backend: ref?.testResult?.backend || (ref?.testResult?.isolated ? 'bwrap' : null),
    summary: ref?.testResult?.summary || null,
  }))
  const checkpointValue = fixReport?.checkpoint
    || result?.checkpoint
    || (promotedFiles.length > 0 ? result?.promotedFiles?.checkpoint || null : null)
  const rawAutoRoute = result?.autoRoute || (preset?.auto_route_reason
    ? {
        reason: preset.auto_route_reason,
        explanation: preset.auto_route_explanation || null,
        category: preset.auto_route_category || null,
        samples: preset.auto_route_samples || 0,
        score: preset.auto_route_score ?? null,
      }
    : null)
  return {
    ok,
    mode: fix ? 'fix' : 'consensus',
    runId: String(result?.runId || fixReport?.runId || runId || ''),
    preset: String(result?.presetName || fixReport?.preset || preset?.name || 'default'),
    answer: String(result?.content || ''),
    winnerIndex: Number.isInteger(result?.winningIndex)
      ? result.winningIndex
      : (Number.isInteger(fixReport?.winnerIndex) ? fixReport.winnerIndex : 0),
    winnerModel: String(result?.winnerModel || fixReport?.winnerModel || ''),
    promotedFiles,
    applied: Boolean(apply && !result?.deferredPromotion && promotedFiles.length > 0),
    deferredPromotion: Boolean(result?.deferredPromotion),
    diff: String(result?.patch || fixReport?.patch || ''),
    testGate: toJsonSafe(testGate),
    fixReport: toJsonSafe(fixReport),
    autoRoute: toJsonSafe(rawAutoRoute),
    costUsd: Number(result?.usage?.totalCostUsd ?? fixReport?.totalCostUsd ?? 0) || 0,
    tokens: Math.round(Number(
      result?.usage?.totalTokens
      ?? ((Number(result?.usage?.totalInputTokens) || 0) + (Number(result?.usage?.totalOutputTokens) || 0))
      ?? 0
    ) || 0),
    durationMs: Number(result?.durationMs ?? fixReport?.durationMs ?? 0) || 0,
    checkpoint: toJsonSafe(checkpointValue),
    error: errorValue,
  }
}

/**
 * Executes one structured MoA invocation (consensus or closed-loop fix).
 */
export async function invokeMoA(rawArgs = {}, deps = {}) {
  const live = typeof deps.live === 'function' ? deps.live() : (deps.live || {})
  const validated = validateInvokeArgs(rawArgs, live, deps)
  const preset = resolveTargetPreset(live, validated.presetName, validated.prompt, deps)
  const callLlm = deps.callLlm
  if (typeof callLlm !== 'function') {
    throw invokeError('LLM caller is unavailable in this host', 500)
  }
  const runId = typeof rawArgs.runId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(rawArgs.runId)
    ? rawArgs.runId
    : crypto.randomUUID()
  const signal = rawArgs.signal && typeof rawArgs.signal.addEventListener === 'function' ? rawArgs.signal : undefined

  let result
  if (validated.fix) {
    const fixRunner = typeof deps.runMoAFixLoop === 'function' ? deps.runMoAFixLoop : runMoAFixLoop
    result = await fixRunner({
      userPrompt: validated.prompt,
      failureOutput: validated.failureOutput,
      preset,
      callLlm,
      cwd: validated.cwd,
      prices: live.prices || {},
      historyFilePath: deps.historyFilePath || null,
      outcomeFilePath: deps.outcomeFilePath || null,
      runId,
      signal,
      onProgress: deps.onProgress || null,
      onStreamDelta: deps.onStreamDelta || null,
      liveCanvas: deps.liveCanvas || null,
      webServerPort: deps.webServerPort || null,
      timeMachineEngine: deps.timeMachineEngine || null,
      checkpointFn: deps.checkpointFn || null,
      rollbackFn: deps.rollbackFn || null,
      verifyFn: deps.verifyFn || null,
      execFn: deps.execFn || null,
      isolatedBackend: deps.isolatedBackend || null,
      maxAttempts: validated.maxFixAttempts ?? undefined,
      budgetUsd: preset.fix_budget_usd ?? 0,
      force: false,
      ctx: deps.ctx || null,
    })
  } else {
    const pipelineRunner = typeof deps.runMoAPipeline === 'function' ? deps.runMoAPipeline : runMoAPipeline
    const deferPromotion = validated.apply === false
    result = await pipelineRunner({
      userPrompt: validated.prompt,
      messages: [],
      preset,
      callLlm,
      cwd: validated.cwd,
      prices: live.prices || {},
      historyFilePath: deps.historyFilePath || null,
      outcomeFilePath: deps.outcomeFilePath || null,
      liveCanvas: deps.liveCanvas || null,
      webServerPort: deps.webServerPort || null,
      timeMachineEngine: deps.timeMachineEngine || null,
      checkpoint: true,
      checkpointFn: deps.checkpointFn || null,
      force: false,
      runId,
      signal,
      ctx: deps.ctx || null,
      onProgress: deps.onProgress || null,
      onStreamDelta: deps.onStreamDelta || null,
      deferPromotion,
      execFn: deps.execFn || null,
      isolatedBackend: deps.isolatedBackend || null,
      includePatch: true,
    })
  }

  return buildStructuredMoaResult(result, {
    fix: validated.fix,
    preset,
    runId,
    apply: validated.apply,
  })
}
