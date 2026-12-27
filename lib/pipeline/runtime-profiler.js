/**
 * DeepSeek Harness Mixture of Agents (MoA) — Static Entrypoint Analyzer / Profiler Gate (#315, #405)
 *
 * Candidate code is untrusted model output. Node's vm module is not a security
 * boundary (host objects and process access are reachable), so this gate does
 * NOT execute candidate code. It statically validates the entrypoint and
 * reports an honest skipped profiler result for the Judge; runtime execution
 * requires an external OS-level sandbox and is intentionally out of scope here.
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { MOA_EVENTS, emitEvent } from '../events.js'
import { bestEffort } from '../best-effort.js'
import { createIsolatedExecutionBackend, isBwrapSetupFailure } from '../moa-exec-backend.js'
import { assertPathContained } from '../workspace/security.js'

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

const PROFILER_HARNESS = `import { pathToFileURL } from 'node:url'
const candidatePath = process.argv[2]
const iterations = Math.max(1, Math.min(10000, Number(process.argv[3]) || 1))
try {
  const mod = await import(pathToFileURL(candidatePath).href + '?t=' + Date.now())
  const fn = mod.__moa_entry
  if (typeof fn !== 'function') throw new Error('entrypoint is not callable')
  try { await fn() } catch (warmupErr) { if (warmupErr) { /* best-effort */ } /* measured calls report the real error */ }
  const memBefore = process.memoryUsage().heapUsed
  const start = process.hrtime.bigint()
  for (let i = 0; i < iterations; i++) await fn()
  const elapsedNs = Number(process.hrtime.bigint() - start)
  const memAfter = process.memoryUsage().heapUsed
  const durationMs = elapsedNs / 1e6
  const avgLatencyMs = iterations > 0 ? durationMs / iterations : 0
  const opsPerSec = durationMs > 0 ? iterations / (durationMs / 1000) : 0
  const heapBytesUsed = Math.max(0, memAfter - memBefore)
  console.log('MOA_PROFILE_RESULT ' + JSON.stringify({ iterations, durationMs, avgLatencyMs, heapBytesUsed, opsPerSec }))
} catch (err) {
  console.log('MOA_PROFILE_ERROR ' + String(err && err.message || err).replace(/\\n/g, ' ').slice(0, 500))
  process.exitCode = 1
}
`

function buildIsolatedCandidateModule(rawCode, entryName) {
  const code = extractExecutableCode(rawCode)
  const usesCjs = /\bmodule\.exports\b|\bexports\./.test(code) && !/^\s*(?:import|export)\b/m.test(code)
  if (usesCjs) {
    const entryExpr = entryName === 'export default'
      ? '(module.exports && (module.exports.__moa_entry || module.exports.default || module.exports))'
      : `(typeof ${entryName} !== 'undefined' ? ${entryName} : (module.exports && (module.exports.${entryName} || module.exports.default)))`
    return {
      isCjs: true,
      code: `${code}\n;module.exports = Object.assign({}, module.exports, { __moa_entry: ${entryExpr} });\n`,
    }
  }
  const exportLine = entryName === 'export default'
    ? 'export { default as __moa_entry };'
    : `export { ${entryName} as __moa_entry };`
  return {
    isCjs: false,
    code: `${code}\n;${exportLine}\n`,
  }
}

function parseProfileMarker(output = '') {
  let result = null
  let error = null
  let resultCount = 0
  for (const match of String(output || '').matchAll(/MOA_PROFILE_(RESULT|ERROR) ([^\n]+)/g)) {
    if (match[1] === 'RESULT') {
      resultCount += 1
      if (resultCount > 1) {
        result = null
        continue
      }
      try { result = JSON.parse(match[2]) } catch { result = null }
    } else if (match[1] === 'ERROR') {
      error = match[2].trim()
    }
  }
  return { result, error, resultCount }
}

function unavailableProfileReport(rawCode, options, backend, reason, fallback) {
  if (fallback) {
    const staticReport = profileCodeExecution(rawCode, options)
    return {
      ...staticReport,
      backend: 'none',
      requestedBackend: backend,
      backendFallbackReason: reason,
    }
  }
  return {
    passed: true,
    skipped: true,
    unsupported: true,
    runtimeExecuted: false,
    staticOnly: true,
    executionDisabled: true,
    backend,
    durationMs: 0,
    avgLatencyMs: 0,
    heapBytesUsed: 0,
    opsPerSec: 0,
    iterations: 0,
    error: null,
    summary: `⏭️ Runtime profiling skipped: isolated backend "${backend}" is unavailable (${reason}).`,
  }
}

/**
 * Opt-in runtime profiling inside the isolated execution backend. Candidate
 * code only runs inside bwrap with no host HOME/root mount and no network.
 * Default/static callers never reach this function.
 */
export async function profileCodeExecutionIsolated(rawCode, options = {}) {
  const {
    iterations = 100,
    timeoutMs = 2000,
    executionBackend = 'auto',
    isolatedBackend = null,
  } = options
  const request = typeof executionBackend === 'string' && executionBackend.trim().toLowerCase() === 'bwrap'
    ? 'bwrap'
    : (typeof executionBackend === 'string' && executionBackend.trim().toLowerCase() === 'auto' ? 'auto' : 'none')
  if (request === 'none') return profileCodeExecution(rawCode, options)

  const staticCheck = profileCodeExecution(rawCode, { iterations, timeoutMs })
  if (!staticCheck.passed) return staticCheck
  const entryName = staticCheck.entrypoint
  if (!entryName) return staticCheck

  const adapter = isolatedBackend || createIsolatedExecutionBackend(request)
  let detection = null
  try { detection = adapter.detect?.() || null } catch (err) { detection = { available: false, reason: err?.message || String(err) } }
  if (!detection?.available) {
    return unavailableProfileReport(rawCode, { iterations, timeoutMs }, request, detection?.reason || 'backend unavailable', request === 'auto')
  }

  let tempDir = null
  try {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'moa-profiler-'))
    const built = buildIsolatedCandidateModule(rawCode, entryName)
    const candidateFilename = built.isCjs ? 'candidate.cjs' : 'candidate.mjs'
    const candidatePath = assertPathContained(tempDir, candidateFilename)
    await fs.writeFile(candidatePath, built.code, 'utf8')
    await fs.writeFile(path.join(tempDir, 'runner.mjs'), PROFILER_HARNESS, 'utf8')
    await fs.mkdir(path.join(tempDir, '.moa-home'), { recursive: true })

    const requestedIterations = Math.max(1, Math.min(10000, Number(iterations) || 100))
    const effectiveTimeoutMs = Math.max(1000, Math.min(30000, Number(timeoutMs) || 2000))
    const runRes = await adapter.run({
      argv: ['node', '--max-old-space-size=256', 'runner.mjs', candidateFilename, String(requestedIterations)],
      cwd: tempDir,
      env: { HOME: path.join(tempDir, '.moa-home'), TMPDIR: '/tmp' },
      timeoutMs: effectiveTimeoutMs,
    })

    if (runRes?.setupError || isBwrapSetupFailure(runRes)) {
      const reason = String(runRes?.stderr || 'bwrap setup failed').split('\n')[0].slice(0, 200)
      if (request === 'auto') {
        return unavailableProfileReport(rawCode, { iterations, timeoutMs }, request, reason, true)
      }
      return unavailableProfileReport(rawCode, { iterations, timeoutMs }, request, reason, false)
    }

    const { result, error, resultCount } = parseProfileMarker(runRes?.stdout)
    const durationRaw = Number(result?.durationMs)
    const avgRaw = Number(result?.avgLatencyMs)
    const opsRaw = Number(result?.opsPerSec)
    const heapRaw = Number(result?.heapBytesUsed)
    const iterationsRaw = Number(result?.iterations)
    const metricsValid = Boolean(result)
      && Number.isFinite(durationRaw) && durationRaw >= 0
      && Number.isFinite(avgRaw) && avgRaw >= 0
      && Number.isFinite(opsRaw) && opsRaw >= 0
      && Number.isFinite(heapRaw) && heapRaw >= 0
      && Number.isInteger(iterationsRaw) && iterationsRaw === requestedIterations
    if (runRes?.exitCode !== 0 || !metricsValid) {
      const errText = error
        || (resultCount > 1
          ? 'Ambiguous profiler result markers'
          : (result && !metricsValid
              ? 'Invalid profiler metrics returned by harness'
              : (runRes?.exitCode === 124
                  ? `Timed out after ${effectiveTimeoutMs}ms`
                  : (runRes?.stderr || `profiler exited with code ${runRes?.exitCode}`).slice(0, 500))))
      return {
        passed: false,
        skipped: false,
        runtimeExecuted: true,
        staticOnly: false,
        executionDisabled: false,
        backend: 'bwrap',
        network: false,
        entrypoint: entryName,
        iterations: 0,
        durationMs: runRes?.durationMs || 0,
        avgLatencyMs: 0,
        heapBytesUsed: 0,
        opsPerSec: 0,
        error: errText,
        summary: `❌ Runtime profiler failed (bwrap, no network): ${errText}`,
      }
    }

    const durationMs = durationRaw
    const avgLatencyMs = avgRaw
    const opsPerSec = opsRaw
    const heapBytesUsed = heapRaw
    const executedIterations = iterationsRaw
    return {
      passed: true,
      skipped: false,
      runtimeExecuted: true,
      staticOnly: false,
      executionDisabled: false,
      backend: 'bwrap',
      network: false,
      entrypoint: entryName,
      iterations: executedIterations,
      durationMs: Number(durationMs.toFixed(3)),
      avgLatencyMs: Number(avgLatencyMs.toFixed(4)),
      heapBytesUsed,
      opsPerSec: Math.round(opsPerSec),
      error: null,
      summary: `⚡ Runtime profile (bwrap, no network): ${staticCheck.entrypoint} × ${executedIterations} in ${durationMs.toFixed(2)}ms (~${avgLatencyMs.toFixed(3)}ms/op, ${Math.round(opsPerSec).toLocaleString()} ops/sec, heap ~${Math.round(heapBytesUsed / 1024)} KB)`,
    }
  } catch (err) {
    return {
      passed: false,
      skipped: false,
      runtimeExecuted: false,
      staticOnly: false,
      executionDisabled: false,
      backend: request,
      entrypoint: entryName,
      iterations: 0,
      durationMs: 0,
      avgLatencyMs: 0,
      heapBytesUsed: 0,
      opsPerSec: 0,
      error: err?.message || String(err),
      summary: `❌ Runtime profiler failed: ${err?.message || String(err)}`,
    }
  } finally {
    if (tempDir) await bestEffort('isolated profiler temp cleanup', () => fs.rm(tempDir, { recursive: true, force: true }))
  }
}

/**
 * Async profiler gate with opt-in isolated runtime execution.
 */
export async function runProfilerGateIsolated(candidates, options = {}) {
  const {
    ctx,
    runId,
    onProgress,
    iterations = 100,
    timeoutMs = 2000,
    executionBackend = 'auto',
    isolatedBackend = null,
  } = options
  const results = []
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { results: [], fastestCandidate: null, profilerDirective: null }
  }
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    const text = typeof cand === 'string' ? cand : cand.output || cand.text || cand.code || ''
    const report = await profileCodeExecutionIsolated(text, {
      iterations,
      timeoutMs,
      executionBackend,
      isolatedBackend,
    })
    if (typeof cand === 'object' && cand !== null) cand.profilerReport = report
    results.push({ candidateIndex: i, model: cand?.model || `Candidate ${i + 1}`, report })
    if (ctx) {
      emitEvent(ctx, MOA_EVENTS.PROFILER_COMPLETE, {
        runId,
        candidateIndex: i,
        durationMs: report.durationMs,
        heapBytesUsed: report.heapBytesUsed,
        opsPerSec: report.opsPerSec,
        passed: report.passed,
        skipped: Boolean(report.skipped),
        backend: report.backend || null,
        error: report.error,
      })
    }
  }
  const valid = results
    .filter((r) => r.report.passed && !r.report.skipped && r.report.runtimeExecuted)
    .sort((a, b) => b.report.opsPerSec - a.report.opsPerSec)
  const fastestCandidate = valid[0] || null
  if (typeof onProgress === 'function' && results.length > 0) {
    const summaryList = results.map((r) => `Ref ${r.candidateIndex + 1}: ${r.report.skipped ? 'SKIPPED' : (r.report.passed ? `${r.report.durationMs}ms` : 'FAIL')}`).join(', ')
    onProgress(`⚡ *Runtime Profiler Gate (${executionBackend}): ${summaryList}*\n`)
  }
  return {
    results,
    fastestCandidate,
    profilerDirective: formatProfilerDirective(results),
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

  const runtimeRan = results.some((r) => r.report?.runtimeExecuted)
  const lines = [
    '### ⚡ RUNTIME PERFORMANCE & CPU/MEMORY PROFILER REPORT',
    runtimeRan
      ? 'Runtime candidate execution ran inside an opt-in isolated OS sandbox (bubblewrap: no network, read-only system runtime, workspace-only write).'
      : 'Runtime candidate execution is disabled for untrusted code (#405); results below are static entrypoint checks only.',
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
