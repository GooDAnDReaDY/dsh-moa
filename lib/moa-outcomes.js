/**
 * DeepSeek Harness Mixture of Agents (MoA) — Outcome-Aware Autopilot
 *
 * Records objective run outcomes (Test Gate / self-healing verdicts, cost,
 * latency, slot composition) in a local append-only ledger and uses the
 * measured pass-rate/cost/latency evidence to pick an `auto` profile.
 * When the category has too little evidence the existing complexity
 * heuristic wins unchanged.
 */

import fs from 'node:fs'
import path from 'node:path'
import { classifyEloCategory } from './moa-elo.js'
import { getDefaultHistoryDir } from './history.js'
import { estimateTaskComplexity, resolveAutoProfile } from './moa-router.js'
import { logger } from './logger.js'

export const DEFAULT_OUTCOME_MIN_SAMPLES = 3
const MAX_OUTCOME_FILE_BYTES = 2 * 1024 * 1024
const MAX_READ_LINES = 2000
const COST_WEIGHT = 0.05
const LATENCY_WEIGHT = 0.03

function normalizeMinSamples(value) {
  return Math.max(1, Math.min(50, boundedInt(value, DEFAULT_OUTCOME_MIN_SAMPLES, 50) || DEFAULT_OUTCOME_MIN_SAMPLES))
}

function cleanText(value, max = 120) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max)
}

function boundedNumber(value, fallback = 0, max = 1_000_000_000) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.min(n, max)
}

function boundedInt(value, fallback = 0, max = 1_000_000) {
  return Math.round(boundedNumber(value, fallback, max))
}

/**
 * Local outcome ledger path. Lives next to the history file directory so
 * per-test DSH_HISTORY_DIR / DSH_HOME isolation also isolates outcomes.
 */
export function getDefaultOutcomeFile() {
  if (process.env.DSH_MOA_OUTCOME_FILE) return process.env.DSH_MOA_OUTCOME_FILE
  return path.join(getDefaultHistoryDir(), 'moa-outcomes.jsonl')
}

function normalizeOutcome(entry = {}) {
  const prompt = typeof entry.prompt === 'string' ? entry.prompt : ''
  const category = cleanText(entry.category, 64) || classifyEloCategory(prompt)
  return {
    v: 1,
    runId: cleanText(entry.runId, 120) || null,
    timestamp: cleanText(entry.timestamp, 40) || new Date().toISOString(),
    category,
    preset: cleanText(entry.preset, 80) || 'default',
    passed: typeof entry.passed === 'boolean' ? entry.passed : null,
    testGatePassed: typeof entry.testGatePassed === 'boolean' ? entry.testGatePassed : null,
    selfHealingPassed: typeof entry.selfHealingPassed === 'boolean' ? entry.selfHealingPassed : null,
    testGateCount: boundedInt(entry.testGateCount, 0, 1000),
    candidateCount: boundedInt(entry.candidateCount, 0, 1000),
    slotCount: boundedInt(entry.slotCount, 0, 1000),
    uniqueModels: boundedInt(entry.uniqueModels, 0, 1000),
    costUsd: boundedNumber(entry.costUsd, 0, 1_000_000),
    durationMs: boundedNumber(entry.durationMs, 0, 86_400_000),
    source: cleanText(entry.source, 40) || 'pipeline',
    winnerIndex: boundedInt(entry.winnerIndex, 0, 1000),
    winnerModel: cleanText(entry.winnerModel, 160) || null,
    promotedCount: boundedInt(entry.promotedCount, 0, 1000),
    autoRoute: cleanText(entry.autoRoute, 80) || null,
  }
}

function rotateOutcomeFileIfNeeded(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false
    const stat = fs.statSync(filePath)
    if (stat.size >= MAX_OUTCOME_FILE_BYTES) {
      const backup = `${filePath}.1`
      try { if (fs.existsSync(backup)) fs.unlinkSync(backup) } catch { /* best effort */ void 0 }
      fs.renameSync(filePath, backup)
      return true
    }
  } catch (err) {
    logger.debug('[dsh-moa:outcomes] rotation warning:', err?.message || err)
  }
  return false
}

/**
 * Appends one normalized outcome record. Recording is fail-safe: a ledger
 * write error must never fail an MoA run.
 */
export async function recordOutcomeAsync(entry = {}, options = {}) {
  try {
    const filePath = options?.filePath || options?.outcomeFilePath || entry?.outcomeFilePath || getDefaultOutcomeFile()
    const normalized = normalizeOutcome(entry)
    const dir = path.dirname(filePath)
    await fs.promises.mkdir(dir, { recursive: true })
    rotateOutcomeFileIfNeeded(filePath)
    await fs.promises.appendFile(filePath, JSON.stringify(normalized) + '\n', 'utf8')
    return normalized
  } catch (err) {
    logger.debug('[dsh-moa:outcomes] failed to record outcome:', err?.message || err)
    return null
  }
}

/**
 * Reads recent outcome records (oldest first) from the local ledger.
 */
export function readOutcomes(filePath = getDefaultOutcomeFile(), options = {}) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return []
    const limit = Math.max(1, Math.min(MAX_READ_LINES, Number(options?.limit) || MAX_READ_LINES))
    const raw = fs.readFileSync(filePath, 'utf8')
    const lines = raw.split('\n').filter(Boolean).slice(-limit)
    const entries = []
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          entries.push(normalizeOutcome(parsed))
        }
      } catch {
        // skip corrupt ledger line
        void 0
      }
    }
    return entries
  } catch (err) {
    logger.debug('[dsh-moa:outcomes] failed to read outcomes:', err?.message || err)
    return []
  }
}

function emptyStats(key) {
  return {
    key,
    runs: 0,
    measured: 0,
    successes: 0,
    failures: 0,
    totalCostUsd: 0,
    totalDurationMs: 0,
    totalCandidates: 0,
    totalSlots: 0,
    totalUniqueModels: 0,
  }
}

function addToStats(stats, entry) {
  stats.runs += 1
  stats.measured += 1
  if (entry.passed === true) stats.successes += 1
  else stats.failures += 1
  stats.totalCostUsd += entry.costUsd
  stats.totalDurationMs += entry.durationMs
  stats.totalCandidates += entry.candidateCount
  stats.totalSlots += entry.slotCount
  stats.totalUniqueModels += entry.uniqueModels
}

function finalizeStats(stats) {
  const n = stats.measured
  const passRate = n > 0 ? stats.successes / n : 0
  return {
    preset: stats.key,
    runs: stats.runs,
    measured: n,
    successes: stats.successes,
    failures: stats.failures,
    passRate: Number(passRate.toFixed(4)),
    avgCostUsd: n > 0 ? Number((stats.totalCostUsd / n).toFixed(6)) : 0,
    avgDurationMs: n > 0 ? Math.round(stats.totalDurationMs / n) : 0,
    avgCandidates: n > 0 ? Number((stats.totalCandidates / n).toFixed(2)) : 0,
    avgSlots: n > 0 ? Number((stats.totalSlots / n).toFixed(2)) : 0,
    avgUniqueModels: n > 0 ? Number((stats.totalUniqueModels / n).toFixed(2)) : 0,
    slotDiversity: n > 0 && stats.totalCandidates > 0
      ? Number((stats.totalUniqueModels / stats.totalCandidates).toFixed(3))
      : 0,
  }
}

/**
 * Aggregates the ledger by category and preset. Only records with an
 * objective boolean verdict (Test Gate / self-healing) count as measured.
 */
export function summarizeOutcomeEntries(entries = []) {
  const categoryMaps = new Map()
  let measured = 0
  let unmeasured = 0
  for (const raw of Array.isArray(entries) ? entries : []) {
    const entry = normalizeOutcome(raw)
    if (typeof entry.passed !== 'boolean') {
      unmeasured += 1
      continue
    }
    measured += 1
    const catKey = entry.category || 'general'
    if (!categoryMaps.has(catKey)) categoryMaps.set(catKey, new Map())
    const presetMap = categoryMaps.get(catKey)
    if (!presetMap.has(entry.preset)) presetMap.set(entry.preset, emptyStats(entry.preset))
    addToStats(presetMap.get(entry.preset), entry)
  }

  const byCategory = Object.create(null)
  for (const [category, presetMap] of categoryMaps.entries()) {
    const presets = Object.create(null)
    let catMeasured = 0
    let catSuccesses = 0
    for (const [preset, stats] of presetMap.entries()) {
      const finalized = finalizeStats(stats)
      presets[preset] = finalized
      catMeasured += finalized.measured
      catSuccesses += finalized.successes
    }
    byCategory[category] = {
      category,
      measured: catMeasured,
      successes: catSuccesses,
      passRate: catMeasured > 0 ? Number((catSuccesses / catMeasured).toFixed(4)) : 0,
      presets,
    }
  }

  return {
    total: Array.isArray(entries) ? entries.length : 0,
    measured,
    unmeasured,
    byCategory,
  }
}

/**
 * Picks a preset from measured outcomes for the prompt's Elo category.
 * Falls back to `fallbackPreset` (the complexity heuristic) whenever the
 * category lacks at least two rival presets with `minSamples` verdicts each.
 */
export function chooseOutcomePreset({
  prompt = '',
  presets = [],
  fallbackPreset = null,
  entries = [],
  enabled = true,
  minSamples = DEFAULT_OUTCOME_MIN_SAMPLES,
  costWeight = COST_WEIGHT,
  latencyWeight = LATENCY_WEIGHT,
} = {}) {
  const category = classifyEloCategory(prompt)
  const heuristicName = fallbackPreset?.name || 'default'
  const sampleFloor = normalizeMinSamples(minSamples)
  const fallbackResult = (reason, explanation, extra = {}) => ({
    preset: fallbackPreset,
    presetName: heuristicName,
    reason,
    explanation,
    category,
    sampleCount: extra.sampleCount || 0,
    minSamples: sampleFloor,
    candidates: extra.candidates || [],
    heuristicPresetName: heuristicName,
  })

  if (!enabled || !fallbackPreset) {
    return fallbackResult('heuristic', 'Outcome-aware autopilot is disabled or has no heuristic target; keeping the complexity heuristic.')
  }

  const summary = summarizeOutcomeEntries(entries)
  const catStats = Object.prototype.hasOwnProperty.call(summary.byCategory, category)
    ? summary.byCategory[category]
    : null
  const availableNames = new Set((presets || []).map((p) => p?.name).filter(Boolean))
  const groups = Object.values(catStats?.presets || {})
    .filter((g) => g.measured >= sampleFloor && availableNames.has(g.preset))

  if (groups.length < 2) {
    const count = catStats?.measured || 0
    const reason = count < sampleFloor ? 'insufficient_samples' : 'insufficient_preset_coverage'
    return fallbackResult(
      reason,
      `Outcome ledger has ${count} measured run(s) in category "${category}" across ${groups.length} eligible preset(s) (need ${sampleFloor} per preset and at least 2 presets); using complexity heuristic "${heuristicName}".`,
      { sampleCount: count, candidates: groups.map((g) => ({ ...g })) }
    )
  }

  const maxCost = Math.max(...groups.map((g) => g.avgCostUsd), 0.000001)
  const maxDuration = Math.max(...groups.map((g) => g.avgDurationMs), 1)
  const scored = groups.map((g) => {
    const confidence = g.measured / (g.measured + sampleFloor)
    const costNorm = g.avgCostUsd / maxCost
    const latencyNorm = g.avgDurationMs / maxDuration
    const utility = g.passRate * confidence - costWeight * costNorm - latencyWeight * latencyNorm
    return {
      ...g,
      confidence: Number(confidence.toFixed(4)),
      utility: Number(utility.toFixed(4)),
    }
  }).sort((a, b) =>
    b.utility - a.utility ||
    b.passRate - a.passRate ||
    a.avgCostUsd - b.avgCostUsd ||
    a.preset.localeCompare(b.preset)
  )

  const best = scored[0]
  const runnerUp = scored[1]
  const chosenPreset = (presets || []).find((p) => p?.name === best.preset) || fallbackPreset
  const explanation = `Outcome ledger (category "${category}", ${catStats.measured} measured runs): selected "${best.preset}" — pass ${Math.round(best.passRate * 100)}% (${best.measured} runs), avg $${best.avgCostUsd.toFixed(4)}/${best.avgDurationMs}ms, utility ${best.utility.toFixed(3)} vs runner-up "${runnerUp.preset}" utility ${runnerUp.utility.toFixed(3)} (pass ${Math.round(runnerUp.passRate * 100)}%). Heuristic would pick "${heuristicName}".`
  logger.info(`[dsh-moa] ${explanation}`)

  return {
    preset: chosenPreset,
    presetName: best.preset,
    reason: 'outcome_ledger',
    explanation,
    category,
    sampleCount: catStats.measured,
    minSamples: sampleFloor,
    heuristicPresetName: heuristicName,
    candidates: scored,
  }
}

/**
 * Resolves the `auto` preset using the outcome ledger, with a conservative
 * fallback to the deterministic complexity heuristic.
 */
export function resolveOutcomeAwareAutoProfile({
  prompt = '',
  presets = [],
  autoPreset = null,
  complexity = null,
  enabled = true,
  minSamples = DEFAULT_OUTCOME_MIN_SAMPLES,
  entries = null,
  outcomeFilePath = null,
} = {}) {
  const effectiveComplexity = complexity || estimateTaskComplexity(prompt)
  const heuristicPreset = resolveAutoProfile(effectiveComplexity, presets, autoPreset)
  const ledgerEntries = Array.isArray(entries) ? entries : readOutcomes(outcomeFilePath || getDefaultOutcomeFile())
  const choice = chooseOutcomePreset({
    prompt,
    presets,
    fallbackPreset: heuristicPreset,
    entries: ledgerEntries,
    enabled,
    minSamples,
  })
  return {
    ...choice,
    complexity: effectiveComplexity,
  }
}

/**
 * Full report for the settings/status API.
 */
export function buildOutcomeAutopilotReport({
  presets = [],
  prompt = '',
  filePath = getDefaultOutcomeFile(),
  autoPreset = null,
} = {}) {
  const entries = readOutcomes(filePath)
  const summary = summarizeOutcomeEntries(entries)
  const targetAuto = autoPreset || (presets || []).find((p) => p?.name === 'auto') || null
  const enabled = targetAuto ? targetAuto.outcome_autopilot_enabled !== false : true
  const minSamples = normalizeMinSamples(targetAuto?.outcome_autopilot_min_samples ?? DEFAULT_OUTCOME_MIN_SAMPLES)
  const complexity = estimateTaskComplexity(prompt || '')
  const recommendation = resolveOutcomeAwareAutoProfile({
    prompt,
    presets,
    autoPreset: targetAuto,
    complexity,
    enabled,
    minSamples,
    entries,
  })
  return {
    enabled,
    minSamples,
    totals: {
      total: summary.total,
      measured: summary.measured,
      unmeasured: summary.unmeasured,
    },
    categories: summary.byCategory,
    recent: entries.slice(-10).reverse(),
    recommendation: {
      presetName: recommendation.presetName,
      reason: recommendation.reason,
      explanation: recommendation.explanation,
      category: recommendation.category,
      sampleCount: recommendation.sampleCount,
      minSamples: recommendation.minSamples,
      complexity: recommendation.complexity,
      heuristicPresetName: recommendation.heuristicPresetName,
      candidates: recommendation.candidates,
    },
  }
}
