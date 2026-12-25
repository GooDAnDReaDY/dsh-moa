/**
 * DeepSeek Harness Mixture of Agents (MoA) — Opt-In Isolated Execution Backend
 *
 * Default execution for untrusted candidates stays the Node permission-model
 * Test Gate (`isolated_execution_backend = 'none'`). When a preset opts into
 * `auto` or `bwrap`, this module probes bubblewrap and runs safe argv commands
 * inside an unprivileged namespace with no network, no host HOME/root mount,
 * a read-only system runtime, and only the candidate workspace writable.
 * If the backend is unavailable the caller reports an honest skipped /
 * unsupported result (explicit `bwrap`) or falls back to the existing Node
 * permission path (`auto`).
 */

import fsSync from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

export const ISOLATED_BACKEND_NAMES = ['none', 'auto', 'bwrap']
export const MAX_ISOLATED_CAPTURE_BYTES = 256 * 1024
export const ISOLATED_BACKEND_SAFE_ENV_KEYS = [
  'HOME', 'TMPDIR', 'TEMP', 'TMP', 'PATH', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'CI', 'NODE_ENV', 'PYTHONDONTWRITEBYTECODE', 'GOCACHE', 'XDG_CACHE_HOME',
]
const ISOLATED_BIN_ALLOWLIST = new Set([
  'node', 'nodejs', 'npm', 'npx', 'pnpm', 'yarn',
  'python', 'python3', 'pytest', 'go', 'cargo', 'rustc',
  'deno', 'bun', 'make', 'tsc', 'vitest', 'jest', 'mocha', 'eslint',
])
const UNSAFE_COMMAND_CHARS = /[\n\r\0;&|<>`$]/

export function normalizeIsolatedBackend(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (raw === 'auto' || raw === 'bwrap') return raw
  return 'none'
}

function resolveBwrapBinary() {
  const envPath = process.env.DSH_MOA_BWRAP_PATH
  const candidates = []
  if (envPath && path.isAbsolute(envPath)) candidates.push(envPath)
  candidates.push('/usr/bin/bwrap', '/bin/bwrap', '/usr/local/bin/bwrap')
  const pathEnv = process.env.PATH || ''
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir && path.isAbsolute(dir)) candidates.push(path.join(dir, 'bwrap'))
  }
  const seen = new Set()
  for (const candidate of candidates) {
    const normalized = path.resolve(candidate)
    if (seen.has(normalized)) continue
    seen.add(normalized)
    try {
      const st = fsSync.statSync(normalized)
      if (st.isFile()) {
        fsSync.accessSync(normalized, fsSync.constants.X_OK)
        return normalized
      }
    } catch {
      // keep searching
      void 0
    }
  }
  return null
}

function addRoBind(args, target) {
  if (!target || target === '/' || !fsSync.existsSync(target)) return
  args.push('--ro-bind', target, target)
}

function addRuntimeMounts(args) {
  if (fsSync.existsSync('/usr')) args.push('--ro-bind', '/usr', '/usr')
  for (const linkPath of ['/bin', '/sbin', '/lib', '/lib64']) {
    try {
      const st = fsSync.lstatSync(linkPath)
      if (st.isSymbolicLink()) {
        const target = fsSync.readlinkSync(linkPath)
        args.push('--symlink', target, linkPath)
      } else if (st.isDirectory()) {
        args.push('--ro-bind', linkPath, linkPath)
      }
    } catch {
      // optional system path
      void 0
    }
  }
  for (const etcPath of ['/etc/ld.so.cache', '/etc/alternatives', '/etc/ssl/certs', '/etc/ssl/openssl.cnf']) {
    addRoBind(args, etcPath)
  }

  const nodeDir = path.dirname(process.execPath)
  if (!nodeDir.startsWith('/usr/') && nodeDir !== '/usr') {
    const nodeRoot = path.basename(nodeDir) === 'bin' ? path.resolve(nodeDir, '..') : nodeDir
    if (nodeRoot !== '/' && nodeRoot.split(path.sep).filter(Boolean).length >= 2) {
      addRoBind(args, nodeRoot)
    }
    addRoBind(args, nodeDir)
  }
}

/**
 * Builds bubblewrap argv mounting only the system runtime (ro), minimal /etc
 * files, fresh /proc + /dev + /tmp, and the candidate execution directory
 * writable at the same absolute path. Network and host HOME are never mounted.
 */
export function buildBwrapSandboxArgs({
  executionDir = '',
  extraReadOnlyPaths = [],
  argv = [],
} = {}) {
  const args = ['--die-with-parent', '--new-session', '--unshare-all', '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp']
  addRuntimeMounts(args)
  const execAbs = executionDir ? path.resolve(executionDir) : ''
  const seenReadOnly = new Set()
  const sensitiveRoots = new Set(['/', '/home', '/root', '/etc', '/var', '/proc', '/sys', '/dev', '/run', '/mnt', '/media', '/boot', '/srv'])
  for (const raw of Array.isArray(extraReadOnlyPaths) ? extraReadOnlyPaths : []) {
    if (!raw || typeof raw !== 'string' || !path.isAbsolute(raw)) continue
    const resolved = path.resolve(raw)
    if (resolved === execAbs) continue
    if (resolved.startsWith('/usr/') || resolved === '/usr' || seenReadOnly.has(resolved)) continue
    let real
    try {
      real = fsSync.realpathSync(resolved)
    } catch {
      continue
    }
    if (real !== resolved) continue
    if (sensitiveRoots.has(real) || seenReadOnly.has(real)) continue
    seenReadOnly.add(real)
    args.push('--ro-bind', real, real)
  }
  if (execAbs) {
    args.push('--bind', execAbs, execAbs, '--chdir', execAbs)
  }
  if (Array.isArray(argv) && argv.length > 0) {
    args.push('--', ...argv)
  }
  return args
}

function buildSafeEnv(overrides = {}) {
  const nodeBinDir = path.dirname(process.execPath)
  const basePath = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
  const env = {
    PATH: `${nodeBinDir}:${basePath}`,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    HOME: '/tmp',
    TMPDIR: '/tmp',
    TEMP: '/tmp',
    TMP: '/tmp',
    CI: 'true',
    NODE_ENV: 'test',
    PYTHONDONTWRITEBYTECODE: '1',
    GOCACHE: '/tmp/go-cache',
    XDG_CACHE_HOME: '/tmp/.cache',
  }
  for (const [key, value] of Object.entries(overrides || {})) {
    if (value === undefined || value === null) continue
    if (ISOLATED_BACKEND_SAFE_ENV_KEYS.includes(key) || /^MOA_[A-Z0-9_]+$/.test(key)) {
      env[key] = String(value)
    }
  }
  return env
}

export { buildSafeEnv as buildIsolatedSafeEnv }

/**
 * Parses a trusted/candidate test script into argv for OS-level isolation.
 * Rejects shell operators/expansions and non-tool binaries. No shell runs.
 */
export function parseIsolatedCommandArgv(command) {
  if (typeof command !== 'string') return null
  const trimmed = command.trim()
  if (!trimmed || UNSAFE_COMMAND_CHARS.test(trimmed) || trimmed.includes('\\')) return null
  const tokens = []
  for (const match of trimmed.matchAll(/"([^"]*)"|'([^']*)'|([^\s]+)/g)) {
    const token = match[1] ?? match[2] ?? match[3] ?? ''
    if (!token || token.includes('..')) return null
    if (token.startsWith('/') && !/^\/(?:usr\/|bin\/|lib\/|lib64\/)/.test(token)) return null
    if (!/^[A-Za-z0-9_./:=@+*?[\]{}~!(),'"%#-]+$/.test(token)) return null
    tokens.push(token)
  }
  if (tokens.length === 0) return null
  const bin = path.basename(tokens[0]).toLowerCase()
  if (!ISOLATED_BIN_ALLOWLIST.has(bin)) return null
  return tokens
}

/**
 * Parses a shell-free `&&` chain of allowlisted commands. Other shell
 * operators, redirections, substitutions and quotes crossing segments are
 * rejected. Each returned segment is an argv array for spawn (no shell).
 */
export function parseIsolatedCommandChain(command) {
  if (typeof command !== 'string') return null
  const trimmed = command.trim()
  if (!trimmed || UNSAFE_COMMAND_CHARS.test(trimmed.replace(/&&/g, ' '))) return null
  if (/\|\||\||\;|<|>|`|\$/.test(trimmed)) return null
  const segments = []
  let current = ''
  let quote = null
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (quote) {
      current += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '&') {
      if (trimmed[i + 1] !== '&') return null
      segments.push(current.trim())
      current = ''
      i += 1
      continue
    }
    current += ch
  }
  if (quote) return null
  segments.push(current.trim())
  const parsed = []
  for (const segment of segments) {
    const argv = parseIsolatedCommandArgv(segment)
    if (!argv) return null
    parsed.push(argv)
  }
  return parsed.length > 0 ? parsed : null
}

export { resolveBwrapBinary }

const SETUP_FAILURE_PATTERN = /bwrap:|setting up uid map|uid map|No permissions to create|Creating new namespace|Failed to setup UID|unprivileged user namespace|Operation not permitted|cannot create new namespace|namespace.*not permitted/i

export function isBwrapSetupFailure(result) {
  if (!result) return false
  const stderr = String(result.stderr || '')
  return Boolean(result.setupError) || SETUP_FAILURE_PATTERN.test(stderr)
}

/**
 * Detects whether the requested isolated backend is usable. Binary and
 * platform checks are synchronous; an optional `probeFn` can supply a
 * capability probe result. Namespace setup failures observed at execution
 * time are classified by isBwrapSetupFailure so callers can fall back
 * (`auto`) or report an honest unsupported/skipped result (`bwrap`).
 */
export function detectIsolatedExecutionBackend(requested = 'none', options = {}) {
  const request = normalizeIsolatedBackend(requested)
  if (request === 'none') {
    return { requested: 'none', backend: 'none', available: false, mode: 'disabled', binary: null, reason: 'isolated execution backend disabled' }
  }
  if (process.platform !== 'linux' && !options.probeFn) {
    return { requested: request, backend: 'bwrap', available: false, mode: 'unavailable', binary: null, reason: 'bubblewrap is only supported on Linux' }
  }
  const binary = resolveBwrapBinary()
  if (!binary) {
    return { requested: request, backend: 'bwrap', available: false, mode: 'unavailable', binary: null, reason: 'bwrap binary not found' }
  }
  if (typeof options.probeFn === 'function') {
    const probe = options.probeFn(binary)
    if (!probe?.ok) {
      return {
        requested: request,
        backend: 'bwrap',
        available: false,
        mode: 'unavailable',
        binary,
        reason: probe?.reason || 'bwrap probe failed',
      }
    }
  }
  return {
    requested: request,
    backend: 'bwrap',
    available: true,
    mode: 'isolated',
    binary,
    reason: 'bubblewrap binary available; namespace setup verified at execution',
  }
}

function isSafeArgvForSandbox(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return false
  const joined = argv.join(' ')
  return !UNSAFE_COMMAND_CHARS.test(joined) && !argv.some((token) => typeof token !== 'string' || !token || token.includes('\0'))
}

function resolvePrmlimitBinary() {
  const fixed = ['/usr/bin/prlimit', '/bin/prlimit']
  for (const candidate of fixed) {
    try {
      const st = fsSync.statSync(candidate)
      if (st.isFile()) {
        fsSync.accessSync(candidate, fsSync.constants.X_OK)
        return candidate
      }
    } catch {
      // optional utility
      void 0
    }
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue
    const candidate = path.join(dir, 'prlimit')
    try {
      const st = fsSync.statSync(candidate)
      if (st.isFile()) {
        fsSync.accessSync(candidate, fsSync.constants.X_OK)
        return candidate
      }
    } catch {
      // optional utility
      void 0
    }
  }
  return null
}

/**
 * Wraps a sandbox command with Linux rlimits when prlimit is available:
 * CPU seconds derived from the wall timeout, max file size 256 MiB, open
 * files 1024, processes 512, and optional address-space cap. No shell is
 * involved; prlimit execs the argv directly.
 */
export function wrapArgvWithResourceLimits(argv, {
  timeoutMs = 15000,
  memoryLimitMb = 2048,
  prlimitBinary = undefined,
} = {}) {
  if (!Array.isArray(argv) || argv.length === 0) return argv
  const binary = prlimitBinary !== undefined ? prlimitBinary : resolvePrmlimitBinary()
  if (!binary) return argv
  const cpuSeconds = Math.max(1, Math.ceil((Math.max(1, Number(timeoutMs) || 15000)) / 1000) + 1)
  const opts = [`--cpu=${cpuSeconds}`, '--fsize=268435456', '--nofile=1024', '--nproc=512']
  const memoryMb = Number(memoryLimitMb)
  if (Number.isFinite(memoryMb) && memoryMb > 0) {
    opts.push(`--as=${Math.round(Math.min(16384, memoryMb) * 1024 * 1024)}`)
  }
  return [binary, ...opts, ...argv]
}

/**
 * Runs a validated argv command inside the prepared bwrap sandbox.
 */
export async function runIsolatedBackend({
  binary,
  argv = [],
  cwd = '',
  env = {},
  timeoutMs = 15000,
  signal = null,
  extraReadOnlyPaths = [],
  maxOutputBytes = MAX_ISOLATED_CAPTURE_BYTES,
  memoryLimitMb = 2048,
} = {}) {
  if (!binary || !isSafeArgvForSandbox(argv)) {
    return { exitCode: 127, stdout: '', stderr: 'Isolated backend: invalid binary or argv', durationMs: 0, backend: 'bwrap' }
  }
  if (signal?.aborted) {
    return { exitCode: 124, stdout: '', stderr: 'Aborted before isolated execution', durationMs: 0, backend: 'bwrap' }
  }
  const started = Date.now()
  const execAbs = path.resolve(cwd || process.cwd())
  const limitedArgv = wrapArgvWithResourceLimits(argv, { timeoutMs, memoryLimitMb })
  const sandboxArgs = buildBwrapSandboxArgs({ executionDir: execAbs, extraReadOnlyPaths, argv: limitedArgv })
  const safeEnv = buildSafeEnv({ ...env, HOME: path.join(execAbs, '.moa-home'), TMPDIR: '/tmp', TEMP: '/tmp', TMP: '/tmp' })

  return await new Promise((resolve) => {
    let child
    try {
      child = spawn(binary, sandboxArgs, {
        cwd: execAbs,
        env: safeEnv,
        shell: false,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      resolve({ exitCode: 127, stdout: '', stderr: err?.message || String(err), durationMs: Date.now() - started, backend: 'bwrap', setupError: true })
      return
    }

    const outChunks = []
    const errChunks = []
    let captured = 0
    let settled = false
    let timedOut = false
    let timeoutHandle = null
    let killHandle = null
    let abortListener = null

    const cleanup = () => {
      if (timeoutHandle) clearTimeout(timeoutHandle)
      if (killHandle) clearTimeout(killHandle)
      if (abortListener && signal?.removeEventListener) signal.removeEventListener('abort', abortListener)
    }
    const finish = (exitCode, extraErr = '') => {
      if (settled) return
      settled = true
      cleanup()
      const stderr = [Buffer.concat(errChunks).toString('utf8'), extraErr].filter(Boolean).join('\n').trim()
      const result = {
        exitCode,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr,
        durationMs: Date.now() - started,
        backend: 'bwrap',
      }
      if (isBwrapSetupFailure(result)) result.setupError = true
      resolve(result)
    }
    const killChild = (sig) => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, sig)
        else child.kill(sig)
      } catch {
        // already exited
        void 0
      }
    }

    const pushCaptured = (chunks, chunk) => {
      const remaining = maxOutputBytes - captured
      if (remaining <= 0) return
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      chunks.push(slice)
      captured += slice.length
    }
    child.stdout?.on('data', (chunk) => pushCaptured(outChunks, chunk))
    child.stderr?.on('data', (chunk) => pushCaptured(errChunks, chunk))
    child.on('error', (err) => finish(127, err?.message || String(err)))
    child.on('close', (code, sig) => {
      if (timedOut) {
        finish(124, `Process timed out after ${timeoutMs}ms`)
        return
      }
      const signalNote = sig ? `\nProcess terminated by signal ${sig}` : ''
      finish(code ?? (sig ? 140 : 1), signalNote)
    })
    if (timeoutMs > 0) {
      timeoutHandle = setTimeout(() => {
        timedOut = true
        killChild('SIGTERM')
        killHandle = setTimeout(() => killChild('SIGKILL'), 1000)
        killHandle.unref?.()
      }, timeoutMs)
      timeoutHandle.unref?.()
    }
    if (signal?.addEventListener) {
      abortListener = () => {
        killChild('SIGTERM')
        const escalate = setTimeout(() => killChild('SIGKILL'), 500)
        escalate.unref?.()
        finish(124, 'Aborted during isolated execution')
      }
      signal.addEventListener('abort', abortListener, { once: true })
    }
  })
}

/**
 * Returns an adapter used by Test Gate / runtime profiler.
 */
export function createIsolatedExecutionBackend(requested = 'none', options = {}) {
  return {
    requested: normalizeIsolatedBackend(requested),
    detect() {
      return detectIsolatedExecutionBackend(requested, options)
    },
    run(runOptions) {
      const detection = detectIsolatedExecutionBackend(requested, options)
      if (!detection.available) {
        return Promise.resolve({
          exitCode: 127,
          stdout: '',
          stderr: `Isolated backend unavailable: ${detection.reason}`,
          durationMs: 0,
          backend: detection.backend || 'bwrap',
          setupError: true,
          unsupported: true,
        })
      }
      return runIsolatedBackend({ ...runOptions, binary: detection.binary })
    },
  }
}
