import { createSpeculativeCallLlm } from './speculative-verifier.js'
import { createCachingCallLlm } from './semantic-cache.js'
import { runSpeculativeMoa } from '../moa-speculative.js'
import { runAdversarialTddLoop } from '../moa-adversarial-tdd.js'
import { assignAdaptivePersonas } from '../moa-adaptive-personas.js'
import { runSubagentSwarm } from '../moa-swarm.js'
import { runReferencesParallel } from '../moa-candidates.js'
import { extractFileBlocks, writeCandidateWorkspace, cleanMoaWorkspaces } from '../workspace/fs.js'
import { verifyFileSyntax } from '../workspace/diff.js'
import { executeTestGateForCandidates } from '../moa-test-gate.js'
import { slotLabel } from '../moa-prompts.js'

export async function stageCandidateRound1({
  effectiveReferences,
  enrichedMessages,
  candidateSystemPrompt,
  refTemp,
  preset,
  maxTokens,
  prices,
  refTimeoutSec,
  isQuorumEnabled,
  gracePeriodSec,
  candidateRetries,
  signal,
  callLlm,
  onProgress,
  cwd,
  runId,
  startTime,
  primaryJudge,
  isRefinement,
  isFastMode,
  collectedCtx,
  testGateEnabled,
  testCommand,
  execFn,
  semanticCacheEnabled,
  semanticCacheTtlHours,
  isolatedBackend = null,
  ctx = null,
}) {
  const isCacheEnabled = Boolean(preset?.semantic_cache_enabled || semanticCacheEnabled)
  const effectiveCallLlm = isCacheEnabled
    ? createCachingCallLlm(callLlm, {
        enabled: true,
        ttlMs: (semanticCacheTtlHours || preset?.semantic_cache_ttl_hours || 168) * 60 * 60 * 1000,
        cwd,
        ctx,
      })
    : callLlm
  let candidateCallLlm = effectiveCallLlm
  const draftModelSlot = typeof preset?.speculative_draft_model === 'object' && preset?.speculative_draft_model?.model
    ? preset.speculative_draft_model
    : typeof preset?.speculative_draft_model === 'string' && preset?.speculative_draft_model
      ? { provider: 'ollama', model: preset.speculative_draft_model }
      : null

  if (preset?.speculative_draft_enabled && draftModelSlot) {
    candidateCallLlm = createSpeculativeCallLlm(effectiveCallLlm, {
      draftSlot: draftModelSlot,
      blockSize: preset.speculative_block_size || 256,
      ctx,
      runId,
      onProgress,
    })
  }

  const lastMsgText = enrichedMessages[enrichedMessages.length - 1]?.content || ''
  const adaptiveRefs = preset?.adaptive_personas_enabled
    ? assignAdaptivePersonas(effectiveReferences, typeof lastMsgText === 'string' ? lastMsgText : '').references
    : effectiveReferences

  let referenceOutputs = null
  if (preset?.speculative_moa_enabled && !preset?.subagent_swarm_enabled) {
    const specRes = await runSpeculativeMoa(
      adaptiveRefs,
      enrichedMessages,
      {
        draftModel: preset.speculative_draft_model,
        systemPrompt: candidateSystemPrompt,
        temperature: refTemp,
        maxTokens,
        prices,
        signal,
      },
      effectiveCallLlm,
      onProgress
    )
    if (!specRes.fallbackToStandard && Array.isArray(specRes.referenceOutputs)) {
      referenceOutputs = specRes.referenceOutputs
    }
  }

  if (!referenceOutputs) {
    referenceOutputs = preset?.subagent_swarm_enabled
    ? await runSubagentSwarm(adaptiveRefs, enrichedMessages, { temperature: refTemp, maxTokens, signal, cwd, runId }, candidateCallLlm, onProgress)
    : await runReferencesParallel(
    adaptiveRefs,
    enrichedMessages,
    {
      systemPrompt: candidateSystemPrompt,
      temperature: refTemp,
      temperature_gradient_enabled: Boolean(preset?.temperature_gradient_enabled),
      local_fallback_enabled: Boolean(preset?.local_fallback_enabled),
      local_fallback_models: preset?.local_fallback_models || [],
      maxTokens,
      prices,
      timeoutSec: refTimeoutSec,
      quorumEnabled: isQuorumEnabled,
      gracePeriodSec,
      maxRetries: candidateRetries,
      signal,
    },
    candidateCallLlm,
    onProgress
  )
  }

  if (signal?.aborted) {
    await cleanMoaWorkspaces(cwd, { runId })
    return { ok: false, abort: true, error: new Error('Turn aborted') }
  }

  const successfulRefs = referenceOutputs.filter((r) => r.ok)
  if (successfulRefs.length === 0) {
    const reasons = referenceOutputs.map((r) => `${r.label}: ${r.error || 'unknown error'}`).join('; ')
    const totalTokens = referenceOutputs.reduce((acc, r) => acc + (r.usage?.totalTokens || 0), 0)
    const totalCostUsd = Number((referenceOutputs.reduce((acc, r) => acc + (r.costUsd || 0), 0)).toFixed(5))
    const failurePayload = {
      kind: 'failure', content: `⚠️ All advisor models (${referenceOutputs.length}) failed: ${reasons}`,
      aggregator: slotLabel(primaryJudge), references: referenceOutputs, presetName: preset?.name || 'default',
      isRefinement, isFastMode, winningIndex: 0, winnerModel: 'none', promotedFiles: [],
      usage: { totalTokens, totalCostUsd, candidates: referenceOutputs.map((r) => ({ label: r.label, usage: r.usage, costUsd: r.costUsd })), aggregator: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 } },
      skippedFiles: collectedCtx?.skippedFiles || 0, skippedList: collectedCtx?.skippedList || [], durationMs: Date.now() - startTime,
    }
    return { ok: false, failurePayload }
  }

  for (let i = 0; i < referenceOutputs.length; i++) {
    const ref = referenceOutputs[i]
    if (!ref.ok) continue
    const files = extractFileBlocks(ref.text)
    ref.files = files
    if (files.length > 0) {
      ref.syntaxWarning = (verifyFileSyntax(files) || []).map((w) => `${w.file}: ${w.error}`).join('; ')
      await writeCandidateWorkspace(cwd, i + 1, files, { runId })
    }
  }

  if (signal?.aborted) {
    await cleanMoaWorkspaces(cwd, { runId })
    return { ok: false, abort: true, error: new Error('Turn aborted') }
  }

  await executeTestGateForCandidates({
    cwd,
    referenceOutputs,
    preset,
    options: {
      testGateEnabled,
      testCommand,
      execFn,
      runId,
      signal,
      executionBackend: preset?.isolated_execution_backend || 'none',
      isolatedBackend,
    },
    onProgress,
  })

  let adversarialTddResult = null
  if (preset?.adversarial_tdd_enabled) {
    adversarialTddResult = await runAdversarialTddLoop({
      cwd,
      runId,
      userPrompt: typeof lastMsgText === "string" ? lastMsgText : "",
      referenceOutputs,
      preset,
      callLlm,
      execFn,
      onProgress,
      signal,
    })
  }

  return { ok: true, referenceOutputs, successfulRefs, adversarialTddResult }
}
