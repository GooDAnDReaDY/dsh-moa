/**
 * DeepSeek Harness Mixture of Agents (MoA) — Test Gate OS & Node Sandbox (#260)
 *
 * Implements OS-level isolation probing, permission model flags,
 * fence module generation, environment sanitization, and evasion inspection.
 */

import path from 'node:path'
import fsSync from 'node:fs'
import { logger } from './logger.js'

export const COMPUTED_SHELL_EVASION = /(?:base64\s+(?:-d|--decode|-D)[^|\n;]*\|\s*(?:ba|z|da)?sh|\beval\s+["']?\$|\bxxd\s+-r[^|\n;]*\|\s*(?:ba|z|da)?sh|\bprintf\s+[^|\n]+\|\s*(?:ba|z|da)?sh|\bopenssl\s+enc\s+-d[^|\n;]*\|\s*(?:ba|z|da)?sh|\bprintf\s+(?:%s|["']%s["'])\s+.*["'](?:\/|mnt|home|tmp|etc|var|usr|root|opt)["']|\$\(\s*(?:printf|echo)\s+.*["'](?:\/|mnt|home|tmp|etc|var|usr|root|opt)["']|\x60\s*(?:printf|echo)\s+.*["'](?:\/|mnt|home|tmp|etc|var|usr|root|opt)["']|\b(?:cat|head|tail|source|\.|touch|rm|cp|mv)\s+["']?\$[A-Za-z_]|>\s*["']?\$[A-Za-z_]|>>\s*["']?\$[A-Za-z_])/i

export const NODE_OPTIONS_EVASION = /(?:\benv\b[^|;\n]*(?:-[^\s]*u\s*NODE_OPTIONS|--unset=NODE_OPTIONS)|\bunset\s+NODE_OPTIONS|\bexport\s+NODE_OPTIONS\s*=|\bNODE_OPTIONS\s*=)/i

export const DANGEROUS_BINARIES = /\b(?:sudo|su|bwrap|chroot|systemd-run)\b/i

export const UNIX_ROOT_PREFIX = /^\/(?:home|root|etc|var|tmp|opt|mnt|srv|media|proc|sys|dev|usr|bin|lib|lib64|run\/(?:user\/\d+|systemd|lock|credentials|secrets|udev|initramfs|mount|shm|dbus|sshd|motd)|sbin|boot|Users\/(?:[a-zA-Z0-9_\-.]+)|Applications|Library|System|Volumes|private)(?:\/|$)/

export const SAFE_SYS_DIRS = /^\/(?:usr\/(?:bin|lib|include)|bin|lib|lib64|etc|dev)(?:\/|$)/

export const SENSITIVE_EXTS = /\.(?:txt|json|env|npmrc|key|ssh|md)/i

/**
 * Well-known Unix account and credential files that must never pass the
 * SAFE_SYS_DIRS whitelist, even without a sensitive file extension (#364).
 */
export const SENSITIVE_SYSTEM_FILES = /\/etc\/(?:passwd|shadow|group|gshadow|sudoers)(?:$|[^\w])/

/**
 * A token is a host filesystem path only when it is a Windows drive path or a
 * POSIX path rooted at a known system directory. A bare leading slash is not
 * enough: HTTP route literals such as "/health" resolve to a drive path on
 * Windows and must not be treated as host escapes (#364).
 */
export function isHostAbsolutePath(token) {
  if (!token || typeof token !== 'string') return false
  if (/^[a-zA-Z]:[\\/]/.test(token)) return true
  return UNIX_ROOT_PREFIX.test(token)
}

export const PATH_TOKEN_REGEX = /(?:[a-zA-Z]:[\\/][^\s"'<>]+|(?<![\w.@/\\])\/(?:[a-zA-Z0-9_\-.]+\/)*[a-zA-Z0-9_\-.]+|(?<![\w.@/\\])\.\.[\\/][^\s"'<>]*)/g

export const OCTAL_HEX_ESCAPE = /\\(?:([0-7]{1,3})|x([0-9a-fA-F]{2}))/g

/**
 * Resolves package manager runner commands (e.g. `npm test`) to direct script invocations
 * to allow execution under Node permission model without requiring --allow-child-process (#260).
 * The package manifest MUST come from the trusted workspace (packageJsonPath), never
 * from a candidate sandbox: candidate-generated package.json scripts are untrusted.
 */
export function resolveTestCommand({ testCommand, executionDir, packageJsonPath, packageJsonText } = {}) {
  if (!testCommand || typeof testCommand !== 'string') return ''
  const trimmed = testCommand.trim()
  const npmMatch = trimmed.match(/^(?:npm\s+(?:run\s+)?test|npm\s+t|pnpm\s+(?:run\s+)?test|pnpm\s+t|yarn\s+test)(?:\s+--?\s*(.*))?$/i)
  if (npmMatch) {
    let rawManifest = null
    if (typeof packageJsonText === 'string') {
      rawManifest = packageJsonText
    } else {
      const pkgFile = packageJsonPath || (executionDir ? path.join(executionDir, 'package.json') : null)
      if (!pkgFile || !fsSync.existsSync(pkgFile)) return ''
      try {
        rawManifest = fsSync.readFileSync(pkgFile, 'utf8')
      } catch (pkgErr) {
        logger.debug('[dsh-moa:sandbox] package.json read error in resolveTestCommand:', pkgErr?.message || pkgErr)
        return ''
      }
    }
    try {
      const pkgObj = JSON.parse(rawManifest)
      const scriptCmd = pkgObj.scripts?.test
      if (scriptCmd && typeof scriptCmd === 'string') {
        const extraArgs = npmMatch[1] ? ` ${npmMatch[1]}` : ''
        return scriptCmd.trim() + extraArgs
      }
    } catch (pkgErr) {
      logger.debug('[dsh-moa:sandbox] package.json parse error in resolveTestCommand:', pkgErr?.message || pkgErr)
    }
    return ''
  }
  return trimmed
}

/**
 * Parses a candidate-created npm test script only when it is a plain Node
 * invocation with safe literal tokens. Shell operators, env stubs and arbitrary
 * binaries are rejected (#405). Returns an argv array or null.
 */
export function parseSafeNodeTestCommand(script) {
  if (!script || typeof script !== 'string') return null
  const normalized = script.trim()
  if (!normalized || /[\n\r;&|<>`$(){}*?[\]~!]/.test(normalized)) return null
  const tokens = []
  const matcher = /"([^"]*)"|'([^']*)'|([^\s]+)/g
  let match
  while ((match = matcher.exec(normalized)) !== null) {
    const token = match[1] ?? match[2] ?? match[3] ?? ''
    if (!token || !/^[A-Za-z0-9_./:=@+-]+$/.test(token)) return null
    tokens.push(token)
  }
  if (tokens.length === 0) return null
  const bin = path.basename(tokens[0]).toLowerCase()
  if (bin !== 'node' && bin !== 'node.exe') return null
  return tokens
}

/**
 * Inspects a command or script string for obfuscation or security environment evasion (#161, #260).
 */
export function isSandboxEvasion(text) {
  if (!text || typeof text !== 'string') return null
  if (COMPUTED_SHELL_EVASION.test(text)) {
    return 'obfuscated or computed command execution'
  }
  if (NODE_OPTIONS_EVASION.test(text)) {
    return 'attempts to bypass sandbox or strip security environment (NODE_OPTIONS)'
  }
  if (DANGEROUS_BINARIES.test(text)) {
    return 'unauthorized privileged or sandbox-escape binary execution'
  }
  return null
}

/**
 * Decodes octal and hex escape sequences in strings.
 */
export function decodeEscapedStrings(str) {
  if (!str || typeof str !== 'string') return ''
  const normalized = str.split(/\\+/).join('\\')
  return normalized.replace(OCTAL_HEX_ESCAPE, (m, oct, hex) => {
    if (oct) return String.fromCharCode(parseInt(oct, 8))
    if (hex) return String.fromCharCode(parseInt(hex, 16))
    return m
  })
}

/**
 * Validates that an executed script or command does not reference files outside allowed roots (#161, #225, #260).
 */
export function scanPathTokensForLeak(text, allowedRoots, executionDir) {
  if (!text || typeof text !== 'string') return null
  const checkText = (t) => {
    const sanitized = t.replace(/https?:\/\/[^\s"'<>]+/gi, '').replace(/\b(?:node|file|npm|data):[^\s"'<>]+/gi, '')
    const matches = sanitized.match(PATH_TOKEN_REGEX) || []
    for (const raw of matches) {
      if (SAFE_SYS_DIRS.test(raw) && !SENSITIVE_EXTS.test(raw) && !SENSITIVE_SYSTEM_FILES.test(raw)) continue
      const isUp = raw.startsWith('..')
      if (!isUp && !isHostAbsolutePath(raw)) continue
      const resolved = path.resolve(executionDir, raw)
      if (!allowedRoots.some((r) => r && (resolved === r || resolved.startsWith(r + path.sep)))) return raw
    }
    return null
  }
  const rawLeak = checkText(text)
  if (rawLeak) return rawLeak
  const segmented = text.match(/\bprintf\s+(?:%s|['"]%s['"])\s+((?:['"][^'"]*['"]\s*)+)/i)
  if (segmented) {
    const assembled = (segmented[1].match(/['"]([^'"]*)['"]/g) || []).map((s) => s.slice(1, -1)).join('')
    const assembledLeak = checkText(assembled)
    if (assembledLeak) return assembledLeak
  }
  const decoded = decodeEscapedStrings(text)
  return decoded !== text ? checkText(decoded) : null
}

/**
 * Sanitizes process environment for untrusted candidate tests (#244, #260).
 */
export function getScrubbedEnv(overrides = {}) {
  const safeVars = new Set([
    'PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TEMP', 'TMP',
    'USER', 'LOGNAME', 'HOME', 'SHELL', 'TERM', 'NODE_ENV', 'SYSTEMROOT',
    'WINDIR', 'COMSPEC', 'PATHEXT',
  ])
  const scrubbed = {}
  for (const [key, val] of Object.entries(process.env)) {
    if (!val || key.startsWith('MOA_') || key.startsWith('DSH_') || key.startsWith('SSH_')) continue
    if (/(API_KEY|TOKEN|SECRET|PASSWORD|PASSWD|AUTH|CREDENTIAL|PRIVATE|KEY|ACCESS)/i.test(key)) {
      continue
    }
    if (safeVars.has(key) || key.startsWith('LC_')) {
      scrubbed[key] = val
    }
  }
  return { ...scrubbed, ...overrides }
}

/**
 * Builds Node.js permission model CLI options (#260).
 *
 * CRITICAL SECURITY CONTRACT:
 * --allow-child-process is never granted: this gate does not wrap execution in an
 * OS-level container, and child processes can strip NODE_OPTIONS and bypass the
 * permission model.
 */
export function buildPermOpts({ allowedReads, executionDir, effectiveHome, fenceFile }) {
  const readFlags = allowedReads.map((p) => `--allow-fs-read=${p}`).join(' ')
  const writeFlags = `--allow-fs-write=${executionDir} --allow-fs-write=${effectiveHome}`
  return `--permission ${readFlags} ${writeFlags} --require ${fenceFile}`
}

/**
 * Generates the source code for the ephemeral runtime fence module (#161, #260).
 */
export function generateFenceCode({ allowedReads }) {
  const allowedJson = JSON.stringify(allowedReads)
  const evasionPattern = JSON.stringify(COMPUTED_SHELL_EVASION.source)
  const nodeOptsPattern = JSON.stringify(NODE_OPTIONS_EVASION.source)
  const unixRootPattern = JSON.stringify(UNIX_ROOT_PREFIX.source)
  const sysDirsPattern = JSON.stringify(SAFE_SYS_DIRS.source)
  const sensExtsPattern = JSON.stringify(SENSITIVE_EXTS.source)
  const sensSysFilesPattern = JSON.stringify(SENSITIVE_SYSTEM_FILES.source)
  const pathTokenPattern = JSON.stringify(PATH_TOKEN_REGEX.source)
  const octalHexPattern = JSON.stringify(OCTAL_HEX_ESCAPE.source)

  return [
    "const cp = require('node:child_process');",
    "const path = require('node:path');",
    `const allowed = ${allowedJson};`,
    "",
    `const COMPUTED_SHELL_EVASION = new RegExp(${evasionPattern}, 'i');`,
    `const NODE_OPTIONS_EVASION = new RegExp(${nodeOptsPattern}, 'i');`,
    `const UNIX_ROOT_PREFIX = new RegExp(${unixRootPattern});`,
    `const SAFE_SYS_DIRS = new RegExp(${sysDirsPattern});`,
    `const SENSITIVE_EXTS = new RegExp(${sensExtsPattern}, 'i');`,
    `const SENSITIVE_SYSTEM_FILES = new RegExp(${sensSysFilesPattern});`,
    `const PATH_TOKEN_REGEX = new RegExp(${pathTokenPattern}, 'g');`,
    `const OCTAL_HEX_ESCAPE = new RegExp(${octalHexPattern}, 'g');`,
    "",
    "function decodeEscaped(str) {",
    "  if (!str || typeof str !== 'string') return '';",
    "  const norm = str.replace(/\\+/g, '\\\\');",
    "  return norm.replace(OCTAL_HEX_ESCAPE, (m, oct, hex) => {",
    "    if (oct) return String.fromCharCode(parseInt(oct, 8));",
    "    if (hex) return String.fromCharCode(parseInt(hex, 16));",
    "    return m;",
    "  });",
    "}",
    "",
    "function isHostAbsolutePath(p) {",
    "  if (!p || typeof p !== 'string') return false;",
    "  if (/^[a-zA-Z]:[\\\\/]/.test(p)) return true;",
    "  return UNIX_ROOT_PREFIX.test(p);",
    "}",
    "",
    "function checkSinglePath(p) {",
    "  if (!p || typeof p !== 'string') return true;",
    "  if (SAFE_SYS_DIRS.test(p) && !SENSITIVE_EXTS.test(p) && !SENSITIVE_SYSTEM_FILES.test(p)) return true;",
    "  const isUp = p.startsWith('..');",
    "  if (!isUp && !isHostAbsolutePath(p)) return true;",
    "  const res = path.resolve(process.cwd(), p);",
    "  return allowed.some(root => root && (res === root || res.startsWith(root + path.sep)));",
    "}",
    "",
    "function scanStringForPaths(str) {",
    "  if (!str || typeof str !== 'string') return true;",
    "  if (!checkSinglePath(str)) return false;",
    "  const dec = decodeEscaped(str);",
    "  if (dec !== str && !checkSinglePath(dec)) return false;",
    "  const matches = str.match(PATH_TOKEN_REGEX) || [];",
    "  for (const m of matches) {",
    "    if (!checkSinglePath(m)) return false;",
    "  }",
    "  if (dec !== str) {",
    "    const decMatches = dec.match(PATH_TOKEN_REGEX) || [];",
    "    for (const m of decMatches) {",
    "      if (!checkSinglePath(m)) return false;",
    "    }",
    "  }",
    "  return true;",
    "}",
    "",
    "function guardChildCall(methodName, cmd, args) {",
    "  throw new Error('ERR_ACCESS_DENIED: child process execution restricted: ' + methodName);",
    "}",
    "",
    "const origSpawn = cp.spawn; cp.spawn = function(cmd, args, opts) { guardChildCall('spawn', cmd, args); return origSpawn.apply(this, arguments); };",
    "const origSpawnSync = cp.spawnSync; cp.spawnSync = function(cmd, args, opts) { guardChildCall('spawnSync', cmd, args); return origSpawnSync.apply(this, arguments); };",
    "const origExecFile = cp.execFile; cp.execFile = function(file, args, opts, cb) { guardChildCall('execFile', file, args); return origExecFile.apply(this, arguments); };",
    "const origExecFileSync = cp.execFileSync; cp.execFileSync = function(file, args, opts) { guardChildCall('execFileSync', file, args); return origExecFileSync.apply(this, arguments); };",
    "const origExec = cp.exec; cp.exec = function(cmd, opts, cb) { guardChildCall('exec', cmd, [cmd]); return origExec.apply(this, arguments); };",
    "const origExecSync = cp.execSync; cp.execSync = function(cmd, opts) { guardChildCall('execSync', cmd, [cmd]); return origExecSync.apply(this, arguments); };",
    "const origFork = cp.fork; cp.fork = function(modulePath, args, opts) { guardChildCall('fork', modulePath, args); return origFork.apply(this, arguments); };",
    "",
    "const fsMod = require('node:fs');",
    "const origRealpathSync = fsMod.realpathSync;",
    "function pathArg(p) {",
    "  if (typeof p === 'string') return p;",
    "  if (Buffer.isBuffer(p)) return p.toString();",
    "  if (p && typeof p === 'object' && p.protocol === 'file:' && typeof p.href === 'string') {",
    "    try { return decodeURIComponent(new URL(p.href).pathname); } catch { return null; }",
    "  }",
    "  return null;",
    "}",
    "function canonicalPath(resolved) {",
    "  let current = resolved;",
    "  const suffix = [];",
    "  while (true) {",
    "    try {",
    "      const real = origRealpathSync(current);",
    "      return suffix.length ? path.join(real, ...suffix.reverse()) : real;",
    "    } catch {",
    "      const parent = path.dirname(current);",
    "      if (parent === current) return resolved;",
    "      suffix.push(path.basename(current));",
    "      current = parent;",
    "    }",
    "  }",
    "}",
    "const allowedReal = allowed.map(canonicalPath);",
    "function guardFs(p, isWrite) {",
    "  const raw = pathArg(p);",
    "  if (raw === null) return;",
    "  const resolved = path.resolve(process.cwd(), raw);",
    "  const canonical = canonicalPath(resolved);",
    "  const checkRoots = isWrite",
    "    ? [process.cwd(), process.env.HOME].filter(Boolean).map(canonicalPath)",
    "    : allowedReal;",
    "  const ok = checkRoots.some(r => r && (canonical === r || canonical.startsWith(r + path.sep)));",
    "  if (!ok) throw new Error('ERR_ACCESS_DENIED: fs access outside sandbox: ' + raw);",
    "}",
    "const origRF = fsMod.readFileSync; fsMod.readFileSync = function(p) { guardFs(p, false); return origRF.apply(this, arguments); };",
    "const origWF = fsMod.writeFileSync; fsMod.writeFileSync = function(p) { guardFs(p, true); return origWF.apply(this, arguments); };",
    "const origAF = fsMod.appendFileSync; fsMod.appendFileSync = function(p) { guardFs(p, true); return origAF.apply(this, arguments); };",
    "const origOpenSync = fsMod.openSync; fsMod.openSync = function(p, flags) { const f = typeof flags === 'string' ? flags : ''; guardFs(p, /[wa+]/.test(f)); return origOpenSync.apply(this, arguments); };",
    "const origReaddirSync = fsMod.readdirSync; fsMod.readdirSync = function(p) { guardFs(p, false); return origReaddirSync.apply(this, arguments); };",
    "const origStatSync = fsMod.statSync; fsMod.statSync = function(p) { guardFs(p, false); return origStatSync.apply(this, arguments); };",
    "const origLstatSync = fsMod.lstatSync; fsMod.lstatSync = function(p) { guardFs(p, false); return origLstatSync.apply(this, arguments); };",
    "const origRealpath = fsMod.realpathSync; fsMod.realpathSync = function(p) { guardFs(p, false); return origRealpath.apply(this, arguments); };",
    "const origRmSync = fsMod.rmSync; fsMod.rmSync = function(p) { guardFs(p, true); return origRmSync.apply(this, arguments); };",
    "const origMkdirSync = fsMod.mkdirSync; fsMod.mkdirSync = function(p) { guardFs(p, true); return origMkdirSync.apply(this, arguments); };",
    "const origUnlinkSync = fsMod.unlinkSync; fsMod.unlinkSync = function(p) { guardFs(p, true); return origUnlinkSync.apply(this, arguments); };",
    "const origRenameSync = fsMod.renameSync; fsMod.renameSync = function(a, b) { guardFs(a, true); guardFs(b, true); return origRenameSync.apply(this, arguments); };",
  ].join('\n')
}
