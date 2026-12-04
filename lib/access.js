/**
 * DeepSeek Harness Mixture of Agents (MoA) — Access Control & Route Guard (#257, #351)
 */

import crypto from 'node:crypto'
import { assertPathContained } from './file-workspace.js'

export function writeJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function readBody(req) {
  return new Promise((resolve, reject) => {
    let acc = ''
    req.on('data', (chunk) => {
      acc += chunk
      if (acc.length > 5 * 1024 * 1024) { req.destroy(); reject(new Error('Payload Too Large')) }
    })
    req.on('end', () => resolve(acc))
    req.on('error', reject)
  })
}

export function isAllowedWorkspace(targetCwd, allowedRoots) {
  if (!targetCwd || typeof targetCwd !== 'string') return false
  for (const root of allowedRoots) {
    if (!root) continue
    try {
      assertPathContained(root, targetCwd)
      return true
    } catch {
      // not within root
    }
  }
  return false
}

export function getConnection(ctx) {
  try {
    const fromCtx = ctx?.reflect?.get
      ? (ctx.reflect.get('connection') || ctx?.connection)
      : (ctx?.get ? (ctx.get('connection') || ctx?.connection) : Reflect.get(ctx || {}, 'connection'))
    if (fromCtx) return fromCtx
    if (ctx?.root) return getConnection(ctx.root)
    return undefined
  } catch {
    return undefined
  }
}

export function isLoopbackIp(ip) {
  if (!ip || typeof ip !== 'string') return false
  const clean = ip.trim().toLowerCase().replace(/^::ffff:/, '').replace(/^\[|\]$/g, '')
  return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost' || clean === 'localhost.'
}

export function hostNameOf(hostHeader) {
  const raw = String(Array.isArray(hostHeader) ? hostHeader[0] : (hostHeader || '')).trim()
  if (!raw) return ''
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']')
    return end !== -1 ? raw.slice(0, end + 1).toLowerCase() : raw.toLowerCase()
  }
  const colon = raw.indexOf(':')
  return (colon !== -1 ? raw.slice(0, colon) : raw).toLowerCase()
}

export function isTrustedLocalHost(hostHeader, ctx = null) {
  const host = hostNameOf(hostHeader)
  if (
    host === '' ||
    host === 'localhost' ||
    host === 'localhost.' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return true
  }

  const envHosts = `${process.env.DSH_TRUSTED_HOST || ''},${process.env.DSH_TRUSTED_HOSTS || ''}`
  for (const part of envHosts.split(',')) {
    const h = hostNameOf(part)
    if (h && h === host) return true
  }

  const ctxHost = ctx?.options?.trustedHost || ctx?.trustedHost || ctx?.config?.trusted_host
  if (ctxHost && hostNameOf(ctxHost) === host) return true

  return false
}

export function cookieNameForAuthority(authority) {
  if (!authority || typeof authority !== 'string') return ''
  const hash = crypto.createHash('sha256').update(authority.trim()).digest('base64url')
  return 'dsh-auth-' + hash
}

export function isLoopbackCookieName(name, host = '', trustedPorts = []) {
  if (!name || typeof name !== 'string' || !name.startsWith('dsh-auth-')) return false
  // #395: the authority comes from the request itself. The old hardcoded
  // 3000/3080/3082 list both leaked our deployment layout into the package and
  // made a cookie on any other loopback port unrecognisable.
  const candidates = new Set()
  const rawHost = String(host || '').trim()
  if (rawHost) candidates.add(rawHost)
  const bare = hostNameOf(rawHost)
  const bareIp = bare.replace(/^\[|\]$/g, '')
  if (bare && isLoopbackIp(bareIp)) {
    candidates.add(bare)
    for (const port of Array.isArray(trustedPorts) ? trustedPorts : []) {
      const value = String(port ?? '').trim()
      if (value) candidates.add(`${bare}:${value}`)
    }
  }
  for (const authority of candidates) {
    if (cookieNameForAuthority(authority) === name) return true
  }
  return false
}

/**
 * Client credential heuristic for browser sessions: a Cookie header carrying
 * any DSH session marker. Deliberately exported as a test seam — the inline
 * access heuristics call each marker check directly, so production has no
 * call site; the assertion surface lives in the access test suites (#373).
 *
 * @test-seam consumed by tests only; do not remove without migrating the
 * access-heuristic assertions.
 */
export function hasClientCredentials(req) {
  if (!req || !req.headers) return false
  const cookie = req.headers.cookie
  if (!cookie || typeof cookie !== 'string') return false
  if (
    cookie.includes('dsh_token=') ||
    cookie.includes('dsh_lan_pin=') ||
    cookie.includes('dsh_auth_session=')
  ) {
    return true
  }

  const parts = cookie.split(';')
  for (const part of parts) {
    const trimmed = part.trim()
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const name = trimmed.slice(0, eqIdx).trim()
    if (name.startsWith('dsh-auth-')) {
      if (!isLoopbackCookieName(name, req.headers.host)) {
        return true
      }
    }
  }
  return false
}

/**
 * Validates whether an incoming HTTP request is authenticated and admitted (#257, #351).
 *
 * Requirements:
 * 1. CSRF protection: rejects sec-fetch-site: cross-site with 403.
 * 2. Reverse proxy inspection: if request is forwarded with non-loopback x-forwarded-for,
 *    verify that the client itself supplied authentic credentials (not just injected loopback proxy cookie).
 * 3. Authoritative DSH connection gate: if connection.requestRejection is present,
 *    its verdict (401, 403, or undefined) is authoritative.
 * 4. Network boundary: non-loopback callers without connection service authentication
 *    fail closed with 401. Loopback callers are admitted ONLY with trusted local Host.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {any} [ctx]
 * @returns {number|undefined} Rejection status (401, 403) or undefined if admitted.
 */
export function getReadRejectionStatus(req, ctx = null) {
  if (!req || !req.headers) return 403

  // 1. Strict CSRF protection: reject cross-site requests
  const site = req.headers['sec-fetch-site']
  if (site === 'cross-site') {
    return 403
  }

  const host = String(req.headers.host || '').trim().toLowerCase()
  const origin = req.headers.origin
  if (origin && origin !== 'null') {
    try {
      const u = new URL(origin)
      if (host && u.host.toLowerCase() !== host) {
        return 403
      }
    } catch {
      return 403
    }
  }

  // 2. Authoritative DSH connection service check (#257, #361)
  const conn = getConnection(ctx) || req?.connectionService || ctx?.connection
  if (conn && typeof conn.requestRejection === 'function') {
    let rejection
    try {
      rejection = conn.requestRejection(req)
    } catch {
      rejection = 403
    }
    if (rejection === undefined) {
      return undefined
    }
    if (rejection !== 401) {
      return typeof rejection === 'number' && Number.isInteger(rejection) && rejection >= 400 && rejection < 600
        ? rejection
        : 403
    }
    // rejection === 401: Connection service reports no authenticated browser session.
    // Proceed to check whether caller is a direct in-process loopback caller.
  }

  // 3. Inspect reverse proxy forwarded state
  const xff = req.headers['x-forwarded-for']
  let isForwardedRemote = false
  if (xff && typeof xff === 'string') {
    const firstIp = xff.split(',')[0].trim()
    if (firstIp && !isLoopbackIp(firstIp)) {
      isForwardedRemote = true
    }
  }

  // 4. Genuine loopback / in-process callers are admitted (#2, #271, #351)
  // Direct loopback traffic (127.0.0.1 / ::1 / localhost) not forwarded from a remote proxy
  // cannot originate from the external network. In-process callers, CLI commands, and
  // adjacent DSH plugins do not carry browser session cookies.
  // DNS-rebinding protection (#351): loopback peer MUST present loopback or configured trusted Host.
  const rawRemote = req?.socket?.remoteAddress || req?.connection?.remoteAddress || ''
  const cleanRemote = String(rawRemote).trim().toLowerCase().replace(/^::ffff:/, '')

  if (cleanRemote && isLoopbackIp(cleanRemote)) {
    if (!isTrustedLocalHost(req.headers.host, ctx)) {
      return 403
    }
    if (!isForwardedRemote) {
      return undefined
    }
  }

  // 5. Network boundary fail-closed evaluation
  if (cleanRemote && !isLoopbackIp(cleanRemote)) {
    return 401
  }

  if (isForwardedRemote) {
    // A request that arrived through a proxy must carry credentials the client
    // itself supplied; a loopback-minted cookie alone is not an identity (#396).
    if (!hasClientCredentials(req)) {
      return 401
    }
    return undefined
  }

  if (!cleanRemote && host) {
    const hostName = hostNameOf(host)
    if (!isLoopbackIp(hostName) && !isTrustedLocalHost(host, ctx)) {
      return 401
    }
  }

  return undefined
}

export function assertAuthorizedRequest(req, res, ctx = null) {
  const status = getReadRejectionStatus(req, ctx)
  if (status !== undefined) {
    writeJson(res, status, {
      ok: false,
      error: status === 401 ? 'Authentication required' : 'Forbidden',
    })
    return false
  }
  return true
}
