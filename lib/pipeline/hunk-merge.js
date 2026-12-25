/**
 * DeepSeek Harness Mixture of Agents (MoA) — Hunk Diff & Three-Way Merge
 *
 * Pure line-range engine shared by the Workbench hunk picker and promotion.
 * A hunk is a contiguous change block between the base snapshot and a
 * candidate. Selection applies only chosen blocks; three-way merge combines
 * selected candidate blocks with local workspace edits and reports conflicts
 * before any file is written.
 */

import crypto from 'node:crypto'
import { computeLineDiff } from '../workspace/diff.js'

export function splitFileLines(text) {
  if (typeof text !== 'string' || text === '') return []
  return text.split(/\r?\n/)
}

export function detectLineEnding(text) {
  return typeof text === 'string' && text.includes('\r\n') ? '\r\n' : '\n'
}

function targetLineEnding(baseText, localText, incomingText) {
  if (typeof localText === 'string' && localText.length > 0) return detectLineEnding(localText)
  if (typeof baseText === 'string' && baseText.length > 0) return detectLineEnding(baseText)
  if (typeof incomingText === 'string' && incomingText.length > 0) return detectLineEnding(incomingText)
  return '\n'
}

function makeHunkId(start, end, oldLines, newLines) {
  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify([start, end, oldLines, newLines]))
    .digest('hex')
    .slice(0, 12)
  return `h-${digest}`
}

function makeBlock(baseLines, start, end, newLines) {
  const oldLines = baseLines.slice(start, end)
  const kind = oldLines.length === 0 ? 'insert' : (newLines.length === 0 ? 'delete' : 'replace')
  return {
    id: makeHunkId(start, end, oldLines, newLines),
    start,
    end,
    oldLines,
    newLines,
    kind,
  }
}

/**
 * Computes contiguous change blocks from base content to variant content.
 * Returned block offsets are zero-based base line indices [start, end).
 */
export function computeChangeBlocks(baseText = '', variantText = '') {
  const base = typeof baseText === 'string' ? baseText : ''
  const variant = typeof variantText === 'string' ? variantText : ''
  if (base === variant) return []
  const baseLines = splitFileLines(base)

  if (base === '') {
    const added = splitFileLines(variant)
    if (added.length === 0) return []
    return [makeBlock(baseLines, 0, 0, added)]
  }

  const diffs = computeLineDiff(base, variant)
  const blocks = []
  let oldPos = 0
  let pending = null

  const flush = () => {
    if (!pending) return
    const block = makeBlock(baseLines, pending.start, oldPos, pending.newLines)
    if (block.oldLines.length > 0 || block.newLines.length > 0) blocks.push(block)
    pending = null
  }

  for (const item of diffs) {
    if (item.type === 'same') {
      flush()
      oldPos += 1
      continue
    }
    if (!pending) pending = { start: oldPos, newLines: [] }
    if (item.type === 'removed') {
      oldPos += 1
    } else if (item.type === 'added') {
      pending.newLines.push(item.line)
    }
  }
  flush()
  return blocks
}

function publicHunk(block, maxLines) {
  const truncated = block.oldLines.length > maxLines || block.newLines.length > maxLines
  return {
    id: block.id,
    kind: block.kind,
    oldStart: block.start + 1,
    oldEnd: block.end,
    newStart: block.start + 1,
    newEnd: block.start + block.newLines.length,
    oldCount: block.oldLines.length,
    newCount: block.newLines.length,
    oldLines: block.oldLines.slice(0, maxLines),
    newLines: block.newLines.slice(0, maxLines),
    truncated,
  }
}

/**
 * Public hunk list for display/selection. Hunk ids are stable for the same
 * base+candidate pair and match the ids accepted by applySelectedHunks and
 * threeWayMerge.
 */
export function computeDiffHunks(baseText = '', candidateText = '', options = {}) {
  const maxLines = Math.max(1, Math.min(500, Number(options?.maxLines) || 200))
  return computeChangeBlocks(baseText, candidateText).map((block) => ({
    file: options?.file || undefined,
    ...publicHunk(block, maxLines),
  }))
}

function normalizeSelection(selectedIds, blocks) {
  if (selectedIds === undefined || selectedIds === null || selectedIds === true) {
    return new Set(blocks.map((b) => b.id))
  }
  if (selectedIds === false) return new Set()
  if (!Array.isArray(selectedIds)) throw new Error('selectedHunkIds must be an array')
  const validIds = new Set(blocks.map((b) => b.id))
  const selected = new Set()
  for (const id of selectedIds) {
    if (typeof id !== 'string' || !validIds.has(id)) {
      throw new Error(`Unknown hunk id: ${String(id)}`)
    }
    selected.add(id)
  }
  return selected
}

function applyBlocksToBase(baseLines, blocks, eol = '\n') {
  if (blocks.length === 0) return baseLines.join(eol)
  const sorted = [...blocks].sort((a, b) => a.start - b.start || a.end - b.end)
  const out = []
  let pos = 0
  for (const block of sorted) {
    if (block.start < pos) throw new Error('Overlapping hunk blocks cannot be applied together')
    if (block.start > pos) out.push(...baseLines.slice(pos, block.start))
    out.push(...block.newLines)
    pos = Math.max(pos, block.end)
  }
  if (pos < baseLines.length) out.push(...baseLines.slice(pos))
  return out.join(eol)
}

/**
 * Applies only the selected candidate hunks onto the base content.
 */
export function applySelectedHunks(baseText = '', candidateText = '', selectedHunkIds) {
  const base = typeof baseText === 'string' ? baseText : ''
  const candidate = typeof candidateText === 'string' ? candidateText : ''
  const baseLines = splitFileLines(base)
  const blocks = computeChangeBlocks(base, candidate)
  const selected = normalizeSelection(selectedHunkIds, blocks)
  return applyBlocksToBase(
    baseLines,
    blocks.filter((b) => selected.has(b.id)),
    base ? detectLineEnding(base) : detectLineEnding(candidate)
  )
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameRange(a, b) {
  return a.start === b.start && a.end === b.end
}

function sameChange(a, b) {
  return sameRange(a, b) && arraysEqual(a.newLines, b.newLines)
}

function blocksConflict(a, b) {
  const aInsert = a.start === a.end
  const bInsert = b.start === b.end
  if (aInsert && bInsert) return a.start === b.start
  if (aInsert) return a.start >= b.start && a.start <= b.end
  if (bInsert) return b.start >= a.start && b.start <= a.end
  return a.start < b.end && b.start < a.end
}

function describeBlock(block) {
  return {
    id: block.id,
    kind: block.kind,
    oldStart: block.start + 1,
    oldEnd: block.end,
    oldLines: block.oldLines.slice(0, 40),
    newLines: block.newLines.slice(0, 40),
    oldCount: block.oldLines.length,
    newCount: block.newLines.length,
  }
}

function mergeBlockOperations(baseLines, localBlocks, incomingBlocks, eol = '\n') {
  const operations = [
    ...localBlocks.map((block) => ({ ...block, source: 'local' })),
    ...incomingBlocks.map((block) => ({ ...block, source: 'incoming' })),
  ].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start
    if (a.end !== b.end) return a.end - b.end
    if (a.source === b.source) return 0
    return a.source === 'local' ? -1 : 1
  })

  const out = []
  let pos = 0
  for (const op of operations) {
    if (op.start < pos) {
      throw new Error(`Conflicting hunk operations at base line ${op.start + 1}`)
    }
    if (op.start > pos) out.push(...baseLines.slice(pos, op.start))
    out.push(...op.newLines)
    pos = Math.max(pos, op.end)
  }
  if (pos < baseLines.length) out.push(...baseLines.slice(pos))
  return out.join(eol)
}

/**
 * Three-way line merge: base -> local (workspace edits) + selected base ->
 * incoming (candidate) hunks. Returns conflicts instead of writing anything.
 */
export function threeWayMerge({
  base = '',
  local = '',
  incoming = '',
  selectedHunkIds,
  file = null,
} = {}) {
  const baseText = typeof base === 'string' ? base : ''
  const localText = typeof local === 'string' ? local : ''
  const incomingText = typeof incoming === 'string' ? incoming : ''
  const baseLines = splitFileLines(baseText)

  if (localText === incomingText) {
    return {
      ok: true,
      content: localText,
      appliedIncoming: 0,
      alreadyApplied: 0,
      localChanges: computeChangeBlocks(baseText, localText).length,
      incomingSelected: 0,
      conflicts: [],
    }
  }

  if (localText === baseText && (selectedHunkIds === undefined || selectedHunkIds === null || selectedHunkIds === true)) {
    const incomingBlocksAll = computeChangeBlocks(baseText, incomingText)
    return {
      ok: true,
      content: mergeBlockOperations(baseLines, [], incomingBlocksAll, targetLineEnding(baseText, localText, incomingText)),
      appliedIncoming: incomingBlocksAll.length,
      alreadyApplied: 0,
      localChanges: 0,
      incomingSelected: incomingBlocksAll.length,
      conflicts: [],
    }
  }

  const localBlocks = computeChangeBlocks(baseText, localText)
  const incomingBlocks = computeChangeBlocks(baseText, incomingText)
  const selected = normalizeSelection(selectedHunkIds, incomingBlocks)
  const selectedIncoming = incomingBlocks.filter((b) => selected.has(b.id))

  const conflicts = []
  const effectiveIncoming = []
  let alreadyApplied = 0

  for (const inc of selectedIncoming) {
    if (localBlocks.some((lb) => sameChange(lb, inc))) {
      alreadyApplied += 1
      continue
    }
    let conflictReason = null
    for (const lb of localBlocks) {
      if (sameRange(lb, inc)) {
        conflictReason = 'both_modified_same_range'
        break
      }
      if (blocksConflict(lb, inc)) {
        conflictReason = 'overlapping_edits'
        break
      }
    }
    if (conflictReason) {
      conflicts.push({
        file,
        incomingHunkId: inc.id,
        reason: conflictReason,
        incoming: describeBlock(inc),
        local: localBlocks.filter((lb) => sameRange(lb, inc) || blocksConflict(lb, inc)).map(describeBlock),
      })
      continue
    }
    effectiveIncoming.push(inc)
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      content: null,
      appliedIncoming: 0,
      alreadyApplied,
      localChanges: localBlocks.length,
      incomingSelected: selectedIncoming.length,
      conflicts,
    }
  }

  const content = mergeBlockOperations(baseLines, localBlocks, effectiveIncoming, targetLineEnding(baseText, localText, incomingText))
  return {
    ok: true,
    content,
    appliedIncoming: effectiveIncoming.length,
    alreadyApplied,
    localChanges: localBlocks.length,
    incomingSelected: selectedIncoming.length,
    conflicts: [],
  }
}
