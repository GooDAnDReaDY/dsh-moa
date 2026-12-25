import { logger } from '../logger.js'
import { bestEffort } from '../best-effort.js'
import { promoteCandidateWorkspace, cleanMoaWorkspaces } from '../workspace/fs.js'
import { snapshotBaseFiles, buildCandidatePatch } from '../workspace/hunk-workspace.js'
import { createPromotedPreview } from '../live-canvas.js'
import { recordMoaRunAsync, candidatesForHistory } from '../history.js'
import { recordOutcomeAsync } from '../moa-outcomes.js'
import { classifyEloCategory } from '../moa-elo.js'
import { emitEvent, MOA_EVENTS } from '../events.js'

export async function stageFastMode({
  successfulRefs,
  referenceOutputs,
  allowCandidateOverride,
  promoteOpts,
  cwd,
  runId,
  signal,
  userPrompt,
  preset,
  isRefinement,
  historyFilePath,
  startTime,
  collectedCtx,
  liveCanvas,
  ctx = null,
  deferPromotion = false,
  outcomeFilePath = null,
  includePatch = false,
}) {
  if (signal?.aborted) {
    await cleanMoaWorkspaces(cwd, { runId })
    return { ok: false, abort: true, error: new Error('Turn aborted') }
  }
  const single = successfulRefs[0]
  let promotedFiles = [], promoteErr = null
  let candidatePatch = ''
  const keepWorkspaces = deferPromotion || allowCandidateOverride
  const needSnapshot = keepWorkspaces || includePatch
  if (needSnapshot) {
    const rels = [...new Set((referenceOutputs || []).flatMap((ref) => (Array.isArray(ref?.files) ? ref.files.map((f) => f?.relativePath) : [])).filter(Boolean))]
    if (rels.length > 0) {
      await bestEffort('moa fast-mode base snapshot', () => snapshotBaseFiles(cwd, runId, rels), ctx?.logger || logger)
    }
  }
  if (deferPromotion) {
    if (single.files?.length > 0) {
      candidatePatch = await buildCandidatePatch(cwd, runId, single.index)
    }
  } else if (single.files?.length > 0) {
    if (includePatch) candidatePatch = await buildCandidatePatch(cwd, runId, single.index)
    try {
      promotedFiles = await promoteCandidateWorkspace(cwd, single.index, { ...promoteOpts, runId, keepMoa: keepWorkspaces })
    } catch (e) { promoteErr = e }
  } else if (!keepWorkspaces) {
    await cleanMoaWorkspaces(cwd, { runId })
  }
  if (!deferPromotion && promoteErr) {
    if (!keepWorkspaces) await cleanMoaWorkspaces(cwd, { runId })
    if (signal?.aborted || promoteErr?.message?.includes('aborted') || promoteErr?.name === 'AbortError' || promoteErr?.message === 'Turn aborted') {
      return { ok: false, abort: true, error: new Error('Turn aborted') }
    }
    const totalTokens = referenceOutputs.reduce((acc, r) => acc + (r.usage?.totalTokens || 0), 0)
    const totalCostUsd = Number((referenceOutputs.reduce((acc, r) => acc + (r.costUsd || 0), 0)).toFixed(5))
    const durationMs = Date.now() - startTime
    try {
      await recordMoaRunAsync({
        id: runId, cwd, prompt: userPrompt, preset: preset?.name || 'default',
        isRefinement, isFastMode: true, candidates: candidatesForHistory(referenceOutputs),
        aggregator: null, winnerIndex: 0, winnerModel: 'none',
        promotedFiles: [], totalTokens, totalCostUsd, durationMs,
        error: promoteErr?.message || String(promoteErr),
      }, historyFilePath || undefined)
    } catch (histErr) {
      logger.warn('[dsh-moa] Failed to record fast synthesis failure in history:', histErr?.message || histErr)
    }
    emitEvent(ctx, MOA_EVENTS.RUN_FINISH, {
      runId, durationMs, totalTokens, totalCostUsd, promotedFiles: [], winnerIndex: 0, error: promoteErr?.message || String(promoteErr),
    })
    return {
      ok: false,
      payload: {
        kind: 'failure', error: promoteErr,
        content: '🛑 Checkpoint or Promotion Failure: ' + (promoteErr?.message || String(promoteErr)),
        aggregator: 'Fast Mode (Direct)', references: referenceOutputs,
        presetName: preset?.name || 'default', isRefinement, isFastMode: true,
        winningIndex: 0, winnerModel: 'none', promotedFiles: [], runId,
        usage: {
          totalTokens, totalCostUsd,
          candidates: referenceOutputs.map((r) => ({ label: r.label, usage: r.usage, costUsd: r.costUsd })),
          aggregator: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 },
        },
        skippedFiles: collectedCtx?.skippedFiles || 0,
        skippedList: collectedCtx?.skippedList || [],
        durationMs,
      }
    }
  }

  const livePreview = deferPromotion
    ? null
    : await createPromotedPreview(liveCanvas, cwd, promotedFiles, referenceOutputs, { winningIndex: single.index })
  const totalTokens = single.usage?.totalTokens || 0
  const totalCostUsd = Number((single.costUsd || 0).toFixed(5))
  const durationMs = Date.now() - startTime

  try {
    await recordMoaRunAsync({
      id: runId, cwd, prompt: userPrompt, preset: preset?.name || 'default',
      isRefinement, isFastMode: true, candidates: candidatesForHistory(referenceOutputs),
      aggregator: null, winnerIndex: single.index, winnerModel: single.label,
      promotedFiles, totalTokens, totalCostUsd, durationMs,
      ...(deferPromotion ? { deferredPromotion: true } : {}),
    }, historyFilePath || undefined)
  } catch (histErr) {
    logger.warn('[dsh-moa] Failed to record fast synthesis run in history:', histErr?.message || histErr)
  }

  try {
    const gateResults = (referenceOutputs || []).filter((r) => r.testResult).map((r) => r.testResult)
    const uniqueModels = new Set((referenceOutputs || []).map((r) => `${r.provider || r.slot?.provider || ''}:${r.model || r.slot?.model || r.label || ''}`).filter((v) => v !== ':'))
    if (!(preset?.fix_mode && deferPromotion)) await recordOutcomeAsync({
      runId,
      timestamp: new Date().toISOString(),
      prompt: userPrompt,
      category: classifyEloCategory(userPrompt),
      preset: preset?.name || 'default',
      passed: gateResults.length > 0 ? gateResults.every((r) => r.passed === true) : null,
      testGatePassed: gateResults.length > 0 ? gateResults.every((r) => r.passed === true) : null,
      selfHealingPassed: null,
      testGateCount: gateResults.length,
      candidateCount: (referenceOutputs || []).length,
      slotCount: (preset?.reference_models || []).length || (referenceOutputs || []).length,
      uniqueModels: uniqueModels.size,
      costUsd: totalCostUsd,
      durationMs,
      source: preset?.fix_mode ? 'fix' : (deferPromotion ? 'deferred' : 'pipeline'),
      winnerIndex: single.index,
      winnerModel: single.label,
      promotedCount: promotedFiles.length,
      autoRoute: preset?.auto_route_reason || null,
    }, (preset?.outcome_file_path || outcomeFilePath) ? { filePath: preset.outcome_file_path || outcomeFilePath } : {})
  } catch (outcomeErr) {
    logger.debug('[dsh-moa:fast-mode] outcome record failed:', outcomeErr?.message || outcomeErr)
  }

  emitEvent(ctx, MOA_EVENTS.RUN_FINISH, {
    runId, durationMs, totalTokens, totalCostUsd, promotedFiles, winnerIndex: single.index,
  })
  return {
    ok: true,
    payload: {
      kind: 'synthesis', content: single.text, aggregator: 'Fast Mode (Direct)', references: referenceOutputs,
      presetName: preset?.name || 'default', isRefinement, isFastMode: true, winningIndex: single.index,
      winnerModel: single.label, promotedFiles, runId, patch: candidatePatch,
      ...(deferPromotion ? { deferredPromotion: true } : {}),
      ...(livePreview ? { liveCanvas: livePreview } : {}),
      usage: { totalTokens, totalCostUsd, candidates: referenceOutputs.map((r) => ({ label: r.label, usage: r.usage, costUsd: r.costUsd })), aggregator: { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 } },
      skippedFiles: collectedCtx?.skippedFiles || 0, skippedList: collectedCtx?.skippedList || [], durationMs,
    }
  }
}
