/**
 * DeepSeek Harness Mixture of Agents (MoA) — Base Snapshot & Hunk Promotion
 *
 * Captures candidate-relevant base file content before promotion (under
 * .moa/<runId>/.base-snapshot), serves hunk diffs relative to that base, and
 * promotes only selected hunks through a three-way merge with current
 * workspace edits. Conflicts abort before any file write.
 */

import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { resolveCandidateFolder, readCandidateFiles } from './fs.js'
import { isSafeRelativePath, normalizeRelativePath } from './security.js'
import { assertPathContained } from './security.js'
import { createPrePromotionCheckpoint } from './checkpoint.js'
import { computeDiffHunks, threeWayMerge } from '../pipeline/hunk-merge.js'
import { bestEffort } from '../best-effort.js'
import { logger } from '../logger.js'

export function isHiddenDiffPath(relativePath) {
  if (!isSafeRelativePath(relativePath)) return true
  const rel = normalizeRelativePath(relativePath)
  const segments = rel.split('/')
  if (segments.some((segment) => segment.startsWith('.'))) return true
  if (/\.(?:pem|key|p12|pfx|env|npmrc|netrc|kdbx)$/i.test(rel)) return true
  return /(?:^|\/)(?:id_rsa|id_ed25519|credentials|secrets?)(?:\.|$)/i.test(rel)
}

export class HunkMergeConflictError extends Error {
  constructor(conflicts = []) {
    const files = [...new Set(conflicts.map((c) => c.file).filter(Boolean))]
    super(`Hunk merge conflict${files.length ? ` in ${files.join(', ')}` : ''}; no files were written`)
    this.name = 'HunkMergeConflictError'
    this.code = 'HUNK_MERGE_CONFLICT'
    this.status = 409
    this.conflicts = conflicts
  }
}

function safeRunId(runId) {
  const safe = String(runId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '')
  if (!safe) throw new Error('Valid runId is required for hunk operations')
  return safe
}

function snapshotPaths(cwd, runId) {
  const safeId = safeRunId(runId)
  const moaRoot = assertPathContained(cwd, '.moa')
  const runRoot = assertPathContained(moaRoot, safeId)
  const snapRoot = assertPathContained(runRoot, '.base-snapshot')
  return {
    safeId,
    moaRoot,
    runRoot,
    snapRoot,
    manifestPath: path.join(snapRoot, 'manifest.json'),
    filesRoot: path.join(snapRoot, 'files'),
  }
}

async function writeAtomic(filePath, content) {
  const dir = path.dirname(filePath)
  await fs.mkdir(dir, { recursive: true })
  const tempPath = path.join(dir, `.moa-atomic-${crypto.randomBytes(6).toString('hex')}.tmp`)
  try {
    await fs.writeFile(tempPath, content, 'utf8')
    await fs.rename(tempPath, filePath)
  } catch (err) {
    await bestEffort('hunk-atomic cleanup', () => fs.rm(tempPath, { force: true }))
    throw err
  }
}

/**
 * Records current base content for the relevant relative paths before any
 * promotion write happens. Idempotent per run: the first snapshot wins.
 */
export async function snapshotBaseFiles(cwd, runId, relativePaths = []) {
  const paths = snapshotPaths(cwd, runId)
  const normalized = [...new Set((Array.isArray(relativePaths) ? relativePaths : [])
    .map((rel) => (typeof rel === 'string' && isSafeRelativePath(rel) ? normalizeRelativePath(rel) : ''))
    .filter(Boolean))]
  if (normalized.length === 0) {
    return { created: false, manifest: await readBaseSnapshotManifest(cwd, runId) }
  }

  const existing = await readBaseSnapshotManifest(cwd, runId)
  if (existing) return { created: false, manifest: existing }

  const manifest = {
    v: 1,
    runId: paths.safeId,
    createdAt: new Date().toISOString(),
    files: {},
  }

  await fs.mkdir(paths.filesRoot, { recursive: true })
  for (const rel of normalized) {
    const sourcePath = assertPathContained(cwd, rel)
    let exists = false
    try {
      const st = await fs.lstat(sourcePath)
      let isRegularFile = st.isFile()
      if (st.isSymbolicLink()) {
        const realBase = await fs.realpath(cwd).catch(() => path.resolve(cwd))
        const realTarget = await fs.realpath(sourcePath)
        if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) {
          throw new Error(`Path traversal violation: symlink "${rel}" resolves outside workspace`)
        }
        isRegularFile = (await fs.stat(sourcePath)).isFile()
      }
      if (isRegularFile) {
        const content = await fs.readFile(sourcePath, 'utf8')
        exists = true
        const dest = assertPathContained(paths.filesRoot, rel)
        await fs.mkdir(path.dirname(dest), { recursive: true })
        await fs.writeFile(dest, content, 'utf8')
        manifest.files[rel] = { exists: true, size: Buffer.byteLength(content, 'utf8') }
      } else {
        manifest.files[rel] = { exists: false, size: 0 }
      }
    } catch (err) {
      if (err?.code === 'ENOENT') {
        manifest.files[rel] = { exists: false, size: 0 }
      } else {
        throw err
      }
    }
  }

  await writeAtomic(paths.manifestPath, JSON.stringify(manifest, null, 2))
  return { created: true, manifest }
}

async function readBaseSnapshotManifest(cwd, runId) {
  try {
    const { manifestPath } = snapshotPaths(cwd, runId)
    if (!fsSync.existsSync(manifestPath)) return null
    const parsed = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    if (!parsed || parsed.v !== 1 || !parsed.files || typeof parsed.files !== 'object') return null
    return parsed
  } catch (err) {
    logger.debug('[dsh-moa:hunks] base snapshot manifest read failed:', err?.message || err)
    return null
  }
}

/**
 * Reads a single base snapshot entry plus its captured content.
 */
export async function readBaseSnapshotFile(cwd, runId, relativePath) {
  if (!isSafeRelativePath(relativePath)) return { available: false, exists: false, content: '' }
  const rel = normalizeRelativePath(relativePath)
  try {
    const paths = snapshotPaths(cwd, runId)
    const manifest = await readBaseSnapshotManifest(cwd, runId)
    if (!manifest) return { available: false, exists: false, content: '' }
    const entry = manifest.files[rel]
    if (!entry) return { available: false, exists: false, content: '' }
    if (!entry.exists) return { available: true, exists: false, content: '' }
    const filePath = assertPathContained(paths.filesRoot, rel)
    const content = await fs.readFile(filePath, 'utf8')
    return { available: true, exists: true, content }
  } catch (err) {
    logger.debug('[dsh-moa:hunks] base snapshot file read failed:', err?.message || err)
    return { available: false, exists: false, content: '' }
  }
}

async function readWorkspaceFile(cwd, relativePath) {
  const full = assertPathContained(cwd, relativePath)
  let st
  try {
    st = await fs.lstat(full)
  } catch (err) {
    if (err?.code === 'ENOENT') return { exists: false, content: '' }
    throw err
  }
  if (st.isSymbolicLink()) {
    const realBase = await fs.realpath(cwd).catch(() => path.resolve(cwd))
    let realTarget
    try {
      realTarget = await fs.realpath(full)
    } catch {
      throw new Error(`Unsafe symlink at "${relativePath}": target is missing or unreadable`)
    }
    if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) {
      throw new Error(`Path traversal violation: "${relativePath}" symlink resolves outside workspace`)
    }
  }
  if (st.isDirectory()) throw new Error(`Cannot promote hunk into directory "${relativePath}"`)
  const content = await fs.readFile(full, 'utf8')
  return { exists: true, content }
}

function normalizeSelections(selections) {
  const map = new Map()
  const add = (rawFile, ids) => {
    if (!rawFile || typeof rawFile !== 'string' || !isSafeRelativePath(rawFile)) return
    const rel = normalizeRelativePath(rawFile)
    if (!Array.isArray(ids)) return
    const cleanIds = ids.filter((id) => typeof id === 'string' && id.trim())
    if (cleanIds.length === 0) return
    const existing = map.get(rel) || []
    map.set(rel, [...new Set([...existing, ...cleanIds])])
  }
  if (Array.isArray(selections)) {
    for (const item of selections) {
      if (item && typeof item === 'object') add(item.file || item.relativePath, item.hunks || item.selectedHunks || [])
    }
  } else if (selections && typeof selections === 'object') {
    for (const [file, ids] of Object.entries(selections)) add(file, ids)
  }
  return map
}

/**
 * Returns candidate hunk data relative to the run's base snapshot.
 */
export async function readCandidateHunks(cwd, runId, candidateTarget, options = {}) {
  const manifest = await readBaseSnapshotManifest(cwd, runId)
  if (!manifest) {
    return {
      available: false,
      reason: 'No base snapshot recorded for this run; hunk selection is unavailable.',
      candidateIndex: candidateTarget,
      files: [],
    }
  }
  const files = await readCandidateFiles(cwd, candidateTarget, { runId })
  const filterFile = typeof options?.file === 'string' && options.file.trim()
    ? normalizeRelativePath(options.file)
    : null
  const selectedFiles = filterFile ? files.filter((f) => normalizeRelativePath(f.relativePath) === filterFile) : files
  const result = []
  for (const file of selectedFiles) {
    const rel = normalizeRelativePath(file.relativePath)
    if (!isSafeRelativePath(rel)) continue
    if (isHiddenDiffPath(rel)) continue
    const base = await readBaseSnapshotFile(cwd, runId, rel)
    if (!base.available) {
      result.push({
        relativePath: rel,
        baseAvailable: false,
        candidateExists: true,
        candidateSize: file.size,
        hunks: [],
      })
      continue
    }
    const hunks = computeDiffHunks(base.content, file.content, {
      file: rel,
      maxLines: options?.maxLines,
    })
    result.push({
      relativePath: rel,
      baseAvailable: true,
      baseExists: base.exists,
      candidateExists: true,
      candidateSize: file.size,
      hunks,
    })
  }
  return {
    available: true,
    candidateIndex: candidateTarget,
    files: result,
  }
}

/**
 * Promotes only the selected hunks from a candidate into the workspace after
 * merging around concurrent local edits. All merges are computed before any
 * write; conflicts throw HunkMergeConflictError (status 409).
 */
export async function promoteSelectedHunks({
  cwd,
  runId,
  candidateIndex,
  selections,
  checkpoint = true,
  checkpointFn = null,
  timeMachineEngine = null,
  webServerPort = null,
  timeoutMs = null,
  force = false,
  checkpointLabel = null,
} = {}) {
  if (!cwd) throw new Error('cwd is required for hunk promotion')
  const selectionMap = normalizeSelections(selections)
  if (selectionMap.size === 0) throw new Error('No hunk selections provided')

  const manifest = await readBaseSnapshotManifest(cwd, runId)
  if (!manifest) throw new Error('No base snapshot recorded for this run; hunk promotion is unavailable')

  const candidateFiles = await readCandidateFiles(cwd, candidateIndex, { runId })
  if (candidateFiles.length === 0) throw new Error(`No candidate files found for candidate ${candidateIndex}`)
  const candidateMap = new Map(candidateFiles.map((f) => [normalizeRelativePath(f.relativePath), f]))

  const plan = []
  const conflicts = []
  for (const [rel, hunkIds] of selectionMap.entries()) {
    if (isHiddenDiffPath(rel)) {
      throw new Error(`Hunk promotion is disabled for hidden/sensitive path "${rel}"`)
    }
    const cand = candidateMap.get(rel)
    if (!cand) throw new Error(`Candidate ${candidateIndex} has no file "${rel}"`)
    const base = await readBaseSnapshotFile(cwd, runId, rel)
    if (!base.available) throw new Error(`Base snapshot has no entry for "${rel}"`)
    const local = await readWorkspaceFile(cwd, rel)
    const merge = threeWayMerge({
      base: base.content,
      local: local.content,
      incoming: cand.content,
      selectedHunkIds: hunkIds,
      file: rel,
    })
    if (!merge.ok) {
      conflicts.push(...merge.conflicts)
      continue
    }
    const changed = !local.exists || merge.content !== local.content
    plan.push({
      relativePath: rel,
      content: merge.content,
      changed,
      appliedIncoming: merge.appliedIncoming,
      alreadyApplied: merge.alreadyApplied,
      localChanges: merge.localChanges,
    })
  }

  if (conflicts.length > 0) throw new HunkMergeConflictError(conflicts)
  const writes = plan.filter((item) => item.changed)
  if (writes.length === 0) {
    return {
      ok: true,
      promotedFiles: [],
      mergedFiles: plan,
      checkpoint: null,
      conflicts: [],
    }
  }

  let snapshot = null
  if (checkpoint !== false) {
    snapshot = await createPrePromotionCheckpoint(cwd, `hunks-${candidateIndex}`, {
      checkpointFn,
      timeMachineEngine,
      port: webServerPort,
      checkpointLabel: checkpointLabel || `moa-hunk-promotion: candidate-${candidateIndex}`,
    })
    if (!snapshot && !force) {
      throw new Error('Pre-promotion checkpoint failed; hunk promotion blocked (pass force: true to override)')
    }
  }

  const baseReal = await fs.realpath(cwd).catch(() => path.resolve(cwd))
  for (const item of writes) {
    const rel = item.relativePath
    const destPath = assertPathContained(cwd, rel)
    try {
      const destLstat = await fs.lstat(destPath)
      if (destLstat.isSymbolicLink()) {
        const destReal = await fs.realpath(destPath).catch(() => null)
        if (destReal && destReal !== baseReal && !destReal.startsWith(baseReal + path.sep)) {
          throw new Error(`Path traversal violation: promotion destination symlink "${rel}" resolves outside workspace`)
        }
      } else if (destLstat.isDirectory()) {
        throw new Error(`Cannot promote hunk into directory "${rel}"`)
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err
    }
  }

  const written = []
  try {
    for (const item of writes) {
      const rel = item.relativePath
      const destPath = assertPathContained(cwd, rel)
      try {
        const destLstat = await fs.lstat(destPath)
        if (destLstat.isSymbolicLink()) await fs.unlink(destPath)
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err
      }
      await writeAtomic(destPath, item.content)
      written.push(rel)
    }
  } catch (err) {
    if (written.length > 0) {
      await bestEffort('hunk rollback after partial write', () => restoreBaseSnapshotFiles(cwd, runId, written), logger)
    }
    throw err
  }

  return {
    ok: true,
    promotedFiles: writes.map((item) => item.relativePath),
    mergedFiles: plan,
    checkpoint: snapshot || null,
    conflicts: [],
  }
}

/**
 * Builds a compact unified-style patch between the run base snapshot and a
 * candidate workspace for structured tool/API results. Truncated per hunk.
 */
export async function buildCandidatePatch(cwd, runId, candidateTarget, options = {}) {
  try {
    const files = await readCandidateFiles(cwd, candidateTarget, { runId })
    if (files.length === 0) return ''
    const maxLines = Math.max(1, Math.min(500, Number(options?.maxLines) || 200))
    const maxChars = Math.max(500, Math.min(100_000, Number(options?.maxChars) || 16000))
    const parts = []
    let length = 0
    for (const file of files) {
      const rel = normalizeRelativePath(file.relativePath)
      if (!isSafeRelativePath(rel)) continue
      if (isHiddenDiffPath(rel)) continue
      const base = await readBaseSnapshotFile(cwd, runId, rel)
      if (!base.available) continue
      const hunks = computeDiffHunks(base.content, file.content, { file: rel, maxLines })
      if (hunks.length === 0) continue
      const chunk = [`--- a/${rel}`, `+++ b/${rel}`]
      for (const hunk of hunks) {
        chunk.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`)
        for (const line of hunk.oldLines) chunk.push(`-${line}`)
        for (const line of hunk.newLines) chunk.push(`+${line}`)
        if (hunk.truncated) chunk.push('... [hunk truncated]')
      }
      const text = chunk.join('\n')
      if (length + text.length > maxChars) {
        if (parts.length > 0) parts.push('... [patch truncated]')
        else parts.push(text.slice(0, maxChars) + '\n... [patch truncated]')
        break
      }
      parts.push(text)
      length += text.length + 1
    }
    return parts.join('\n')
  } catch (err) {
    logger.debug('[dsh-moa:hunks] patch build failed:', err?.message || err)
    return ''
  }
}

/**
 * Restores listed paths from the run's base snapshot (used when a promoted
 * repair candidate fails post-apply verification and time-machine rollback is
 * unavailable). Files absent in the snapshot are removed.
 */
export async function restoreBaseSnapshotFiles(cwd, runId, relativePaths = []) {
  const manifest = await readBaseSnapshotManifest(cwd, runId)
  if (!manifest) return { restored: [], reason: 'No base snapshot recorded for this run' }
  const restored = []
  const skipped = []
  for (const raw of Array.isArray(relativePaths) ? relativePaths : []) {
    if (typeof raw !== 'string' || !isSafeRelativePath(raw)) continue
    const rel = normalizeRelativePath(raw)
    const entry = manifest.files[rel]
    if (!entry) {
      skipped.push(rel)
      continue
    }
    const destPath = assertPathContained(cwd, rel)
    if (!entry.exists) {
      try {
        await fs.rm(destPath, { force: true })
        restored.push(rel)
      } catch (err) {
        logger.debug('[dsh-moa:hunks] failed to remove created file during restore:', err?.message || err)
        skipped.push(rel)
      }
      continue
    }
    const base = await readBaseSnapshotFile(cwd, runId, rel)
    if (!base.available) {
      skipped.push(rel)
      continue
    }
    await writeAtomic(destPath, base.content)
    restored.push(rel)
  }
  return { restored, skipped }
}
