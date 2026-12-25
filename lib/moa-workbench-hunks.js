/**
 * DeepSeek Harness Mixture of Agents (MoA) — Workbench Hunk Handlers
 */

import path from 'node:path'
import { getMoaRunById } from './history.js'
import { writeJson, readBody } from './access.js'
import { normalizeRelativePath } from './workspace/security.js'
import { readCandidateHunks, promoteSelectedHunks } from './workspace/hunk-workspace.js'

function resolveCandidateTarget(raw) {
  if (raw === 'curator-synthesis' || raw === 'workbench-glue') return raw
  const text = typeof raw === 'number' ? String(raw) : (typeof raw === 'string' ? raw.trim() : '')
  if (/^[1-9]\d*$/.test(text)) return Number.parseInt(text, 10)
  return null
}

export async function handleWorkbenchHunksGet(req, res, { runId, defaultCwd }) {
  if (!runId) return writeJson(res, 400, { ok: false, error: 'runId parameter is required' })
  try {
    const run = getMoaRunById(runId)
    if (!run) return writeJson(res, 404, { ok: false, error: 'Run not found' })
    const u = new URL(req.url || '', 'http://127.0.0.1')
    const candidateTarget = resolveCandidateTarget(u.searchParams.get('candidate') || '1') || 1
    const rawFile = u.searchParams.get('file') || ''
    const file = rawFile ? normalizeRelativePath(rawFile) : null
    const maxLines = Math.max(1, Math.min(500, Number.parseInt(u.searchParams.get('maxLines') || '200', 10) || 200))
    const effectiveCwd = run.cwd || defaultCwd
    const data = await readCandidateHunks(effectiveCwd, runId, candidateTarget, { file, maxLines })
    writeJson(res, 200, { ok: true, runId, ...data })
  } catch (err) {
    writeJson(res, 500, { ok: false, error: err?.message || String(err) })
  }
}

export async function handleWorkbenchHunksPromote(req, res, { runId, defaultCwd, webServerPort, timeMachineEngine }) {
  if (!runId) return writeJson(res, 400, { ok: false, error: 'runId parameter is required' })
  try {
    const raw = await readBody(req)
    const payload = JSON.parse(raw || '{}')
    const run = getMoaRunById(runId)
    if (!run) return writeJson(res, 404, { ok: false, error: 'Run not found' })
    const effectiveCwd = run.cwd || defaultCwd
    if (payload?.cwd !== undefined) {
      if (typeof payload.cwd !== 'string') {
        return writeJson(res, 400, { ok: false, error: 'cwd must be a string' })
      }
      if (path.resolve(payload.cwd) !== path.resolve(effectiveCwd)) {
        return writeJson(res, 403, { ok: false, error: 'Forbidden: cwd does not match recorded run cwd' })
      }
    }
    const candidateTarget = resolveCandidateTarget(payload?.candidateIndex ?? 1)
    if (typeof candidateTarget !== 'number') {
      return writeJson(res, 400, { ok: false, error: 'candidateIndex must be a candidate number (>= 1)' })
    }
    const selections = payload?.hunks || payload?.selections
    const result = await promoteSelectedHunks({
      cwd: effectiveCwd,
      runId,
      candidateIndex: candidateTarget,
      selections,
      checkpoint: true,
      webServerPort,
      timeMachineEngine,
      force: false,
    })
    writeJson(res, 200, { ok: true, candidateIndex: candidateTarget, ...result })
  } catch (err) {
    if (err?.code === 'HUNK_MERGE_CONFLICT') {
      return writeJson(res, 409, { ok: false, code: err.code, error: err.message, conflicts: err.conflicts || [] })
    }
    const validationError = /required|provided|No (?:base snapshot|candidate files|hunk selections)|has no file|has no entry|Unknown hunk|candidateIndex|hidden\/sensitive/.test(err?.message || '')
    writeJson(res, validationError ? 400 : 500, { ok: false, error: err?.message || String(err) })
  }
}
