import fsSync from 'node:fs'
import path from 'node:path'

export function isSafeRelativePath(relPath) {
  if (!relPath || typeof relPath !== 'string') return false
  const trimmed = relPath.trim()
  if (!trimmed || path.isAbsolute(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\')) return false
  const normalized = path.normalize(trimmed)
  return !(!normalized || normalized === '.' || normalized.startsWith('..') || path.isAbsolute(normalized))
}

/**
 * Canonical POSIX form of a workspace-relative path. Candidate file paths are
 * produced by models and always use '/' separators, so normalization must not
 * depend on the host platform (#363).
 */
export function normalizeRelativePath(relPath) {
  if (!relPath || typeof relPath !== 'string') return ''
  const posix = String(relPath).trim().replace(/\\/g, '/')
  const normalized = path.posix.normalize(posix)
  return normalized.replace(/^(\.\/)+/, '').replace(/^\/+/, '')
}

/**
 * Resolves a path below the canonical base, following symlinks (including
 * dangling ones) and rejecting any link that escapes the base. Missing
 * trailing components are preserved lexically.
 */
function resolvePhysicalUnderBase(realBase, parts, depth = 0) {
  if (depth > 32) throw new Error('Path traversal violation: symlink resolution loop')
  let physical = realBase
  for (let i = 0; i < parts.length; i++) {
    const candidate = path.join(physical, parts[i])
    let stat
    try {
      stat = fsSync.lstatSync(candidate)
    } catch (err) {
      if (err?.code === 'ENOENT') {
        return path.join(physical, ...parts.slice(i))
      }
      throw err
    }
    if (stat.isSymbolicLink()) {
      const link = fsSync.readlinkSync(candidate)
      const target = path.isAbsolute(link)
        ? path.normalize(link)
        : path.resolve(path.dirname(candidate), link)
      if (target !== realBase && !target.startsWith(realBase + path.sep)) {
        throw new Error(`Path traversal violation: symlink "${candidate}" resolves outside "${realBase}"`)
      }
      return resolvePhysicalUnderBase(realBase, [...path.relative(realBase, target).split(path.sep).filter(Boolean), ...parts.slice(i + 1)], depth + 1)
    }
    physical = candidate
  }
  return physical
}

/**
 * Asserts that a resolved path is strictly contained within baseDir, verifying
 * both lexical boundaries and physical canonical symlink resolution. Dangling
 * symlink components that point outside baseDir are rejected as well (#405).
 */
export function assertPathContained(baseDir, subPath) {
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(resolvedBase, subPath)
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Path traversal violation: "${subPath}" escapes base directory "${baseDir}"`)
  }

  let realBase = null
  try {
    realBase = fsSync.realpathSync(resolvedBase)
  } catch {
    return resolvedTarget
  }

  try {
    const realTarget = fsSync.realpathSync(resolvedTarget)
    if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) {
      throw new Error(`Path traversal violation: symlink "${subPath}" resolves outside "${baseDir}"`)
    }
    return resolvedTarget
  } catch (targetErr) {
    if (targetErr?.message?.startsWith('Path traversal violation')) throw targetErr
    if (targetErr?.code !== 'ENOENT') return resolvedTarget
  }

  const relative = path.relative(resolvedBase, resolvedTarget)
  const parts = relative ? relative.split(path.sep).filter(Boolean) : []
  try {
    resolvePhysicalUnderBase(realBase, parts)
  } catch (err) {
    if (err?.message?.startsWith('Path traversal violation')) throw err
  }

  return resolvedTarget
}

/**
 * Resolves directory paths for candidate sandboxes with optional runId scoping.
 */

export function isLoopbackUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false
  try {
    const u = new URL(urlStr)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const h = u.hostname.replace(/^\[|\]$/g, '')
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h)
  } catch {
    return false
  }
}

/**
 * Best-effort integration with dsh-time-machine to create a shadow Git checkpoint
 * before candidate promotion overwrites files in the project workspace.
 */
