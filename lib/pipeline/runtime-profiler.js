/**
 * DeepSeek Harness Mixture of Agents (MoA) — Static Entrypoint Analyzer / Profiler Gate (#315, #405)
 *
 * Candidate code is untrusted model output. Node's vm module is not a security
 * boundary (host objects and process access are reachable), so this gate does
 * NOT execute candidate code. It statically validates the entrypoint and
 * reports an honest skipped profiler result for the Judge; runtime execution
 * requires an external OS-level sandbox and is intentionally out of scope here.
 */

import { MOA_EVENTS, emitEvent } from '../events.js'

/**
 * Extracts executable JavaScript code from markdown fences or raw code.
 *
 * @param {string} text
 * @returns {string}
 */
export function extractExecutableCode(text) {
  if (!text || typeof text !== 'string') return ''
  const jsFenceMatch = text.match(/```(?:javascript|js|node)\s*\n([\s\S]*?)\n```/i)
  if (jsFenceMatch && jsFenceMatch[1]) {
    return jsFenceMatch[1]
  }
  const anyFenceMatch = text.match(/```\w*\s*\n([\s\S]*?)\n```/)
  if (anyFenceMatch && anyFenceMatch[1]) {
    return anyFenceMatch[1]
  }
  return text
}

/**
 * Canonical entrypoint names the profiler accepts without guessing (#369).
 */
export const PROFILER_ENTRY_NAMES = ['main', 'solve', 'run', 'handler', 'benchmark']

/**
 * Collects top-level function declarations and function-valued bindings from source.
 * Returns names in declaration order.
 *
 * @param {string} source
 * @returns {string[]}
 */
export function collectDeclaredFunctionNames(source) {
  if (!source || typeof source !== 'string') return []
  const names = []
  const seen = new Set()
  const push = (name) => {
    if (name && !seen.has(name)) {
      seen.add(name)
      names.push(name)
    }
  }
  for (const m of source.matchAll(/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) push(m[1])
  for (const m of source.matchAll(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/gm)) push(m[1])
  return names
}

/**
 * Statically validates candidate code and its declared entrypoint without executing it.
 *
 * @param {string} rawCode - Candidate source code or markdown
 * @param {object} [options]
 * @returns {object} Profiler report (always non-executing; skipped=true)
 */
export function profileCodeExecution(rawCode, options = {}) {
  const { iterations = 100, timeoutMs = 2000 } = options
  const code = extractExecutableCode(rawCode)
  if (!code || !code.trim()) {
    return {
      passed: false,
      skipped: false,
      durationMs: 0,
      heapBytesUsed: 0,
      opsPerSec: 0,
      iterations: 0,
      error: 'Empty or unexecutable code provided for profiling.',
      summary: 'Profiler skipped: no executable code.',
    }
  }

  const declaredNames = collectDeclaredFunctionNames(code)
  let entryName = /^\s*export\s+default\b/m.test(code) ? 'export default' : null
  if (!entryName) {
    if (options.entrypointName && declaredNames.includes(options.entrypointName)) {
      entryName = options.entrypointName
    } else {
      const canonical = declaredNames.filter((n) => PROFILER_ENTRY_NAMES.includes(n))
      entryName = canonical.length > 0 ? canonical[0] : (declaredNames.length === 1 ? declaredNames[0] : null)
    }
  }

  if (!entryName) {
    const reason = declaredNames.length === 0
      ? 'no declared entrypoint function found'
      : `ambiguous entrypoint: ${declaredNames.slice(0, 5).join(', ')}${declaredNames.length > 5 ? ', ...' : ''}`
    return {
      passed: true,
      skipped: true,
      staticOnly: true,
      executionDisabled: true,
      durationMs: 0,
      avgLatencyMs: 0,
      heapBytesUsed: 0,
      opsPerSec: 0,
      iterations: 0,
      error: null,
      summary: `⏭️ Profiler skipped: ${reason}. Declare a canonical entrypoint (main/solve/run/handler), export default, or pass options.entrypointName.`,
    }
  }

  return {
    passed: true,
    skipped: true,
    staticOnly: true,
    executionDisabled: true,
    entrypoint: entryName,
    declaredFunctions: declaredNames,
    durationMs: 0,
    avgLatencyMs: 0,
    heapBytesUsed: 0,
    opsPerSec: 0,
    iterations: 0,
    error: null,
    summary: `⏭️ Runtime profiling skipped: candidate execution is disabled for untrusted code (static entrypoint: ${entryName}; requested ${iterations} iterations, timeout ${timeoutMs}ms).`,
  }
}

/**
 * Runs runtime performance profiling across all candidate solutions.
 *
 * @param {Array<object>} candidates
 * @param {object} [options]
 * @returns {object} Profiler gate result
 */
export function runProfilerGate(candidates, options = {}) {
  const {
    ctx,
    runId,
    onProgress,
    iterations = 100,
    timeoutMs = 2000,
  } = options

  const results = []
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return {
      results: [],
      fastestCandidate: null,
      profilerDirective: null,
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    const text = typeof cand === 'string' ? cand : cand.output || cand.text || cand.code || ''
    const report = profileCodeExecution(text, { iterations, timeoutMs })

    if (typeof cand === 'object' && cand !== null) {
      cand.profilerReport = report
    }

    results.push({
      candidateIndex: i,
      model: cand?.model || `Candidate ${i + 1}`,
      report,
    })

    if (ctx) {
      emitEvent(ctx, MOA_EVENTS.PROFILER_COMPLETE, {
        runId,
        candidateIndex: i,
        durationMs: report.durationMs,
        heapBytesUsed: report.heapBytesUsed,
        opsPerSec: report.opsPerSec,
        passed: report.passed,
        error: report.error,
      })
    }
  }

  // Sort passing candidates by throughput (opsPerSec) descending; skipped candidates
  // (undetermined entrypoint) carry no measurement and never compete
  const valid = results.filter((r) => r.report.passed && !r.report.skipped).sort((a, b) => b.report.opsPerSec - a.report.opsPerSec)
  const fastestCandidate = valid[0] || null

  if (typeof onProgress === 'function' && results.length > 0) {
    const summaryList = results.map((r) => `Ref ${r.candidateIndex + 1}: ${r.report.passed ? `${r.report.durationMs}ms` : 'TIMEOUT'}`).join(', ')
    onProgress(`⚡ *Runtime Profiler Gate*: ${summaryList}\n`)
  }

  const profilerDirective = formatProfilerDirective(results)

  return {
    results,
    fastestCandidate,
    profilerDirective,
  }
}

/**
 * Formats profiler benchmarks into a clear prompt directive for the Judge.
 *
 * @param {Array<object>} results
 * @returns {string|null}
 */
export function formatProfilerDirective(results) {
  if (!Array.isArray(results) || results.length === 0) return null

  const lines = [
    '### ⚡ RUNTIME PERFORMANCE & CPU/MEMORY PROFILER REPORT',
    'Runtime candidate execution is disabled for untrusted code (#405); results below are static entrypoint checks only.',
  ]

  for (const r of results) {
    const label = `Candidate ${r.candidateIndex + 1}`
    const rep = r.report
    if (rep.skipped) {
      lines.push(
        `- **${label}**: ℹ️ ${rep.summary}`
      )
    } else if (rep.passed) {
      const kb = Math.round(rep.heapBytesUsed / 1024)
      lines.push(
        `- **${label}**: ⏱️ **${rep.durationMs}ms** total (~${rep.avgLatencyMs}ms/op) | **${rep.opsPerSec.toLocaleString()} ops/sec** | Heap: ~${kb} KB`
      )
    } else {
      lines.push(
        `- **${label}**: ❌ **PERFORMANCE FAILURE**: ${rep.error}`
      )
    }
  }

  lines.push(
    '\n**Judge Performance Guideline**: Penalize solutions with excessive latency or timeout failures. Prefer implementations demonstrating clean algorithmic scalability and minimal memory footprint.'
  )

  return lines.join('\n')
}
